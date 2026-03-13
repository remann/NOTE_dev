'use client';

import { useState, useEffect } from 'react';
import { auth, db } from '@/lib/firebase';
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut,
  User 
} from 'firebase/auth';
import { 
  collection, 
  query, 
  where, 
  onSnapshot, 
  addDoc, 
  serverTimestamp,
  orderBy,
  doc,
  deleteDoc
} from 'firebase/firestore';
import { 
  Plus, 
  Book, 
  LogOut, 
  FileText, 
  Send, 
  Trash2, 
  ChevronLeft,
  Loader2,
  Upload
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { extractTextFromPdf } from '@/lib/pdf';
import { chatWithSources } from '@/lib/gemini';

// --- Types ---
interface Notebook {
  id: string;
  title: string;
  userId: string;
  createdAt: any;
}

interface Source {
  id: string;
  title: string;
  content: string;
  type: 'pdf' | 'text';
}

interface Message {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: any;
}

export default function NotebookLM() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [activeNotebook, setActiveNotebook] = useState<Notebook | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // --- Auth ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const login = () => signInWithPopup(auth, new GoogleAuthProvider());
  const logout = () => signOut(auth);

  // --- Notebooks Subscription ---
  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'notebooks'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setNotebooks(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Notebook)));
    });
    return unsubscribe;
  }, [user]);

  // --- Active Notebook Subscription ---
  useEffect(() => {
    if (!activeNotebook) return;

    // Sources
    const sourcesUnsubscribe = onSnapshot(
      collection(db, 'notebooks', activeNotebook.id, 'sources'),
      (snapshot) => {
        setSources(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Source)));
      }
    );

    // Messages
    const messagesQ = query(
      collection(db, 'notebooks', activeNotebook.id, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const messagesUnsubscribe = onSnapshot(messagesQ, (snapshot) => {
      setMessages(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Message)));
    });

    return () => {
      sourcesUnsubscribe();
      messagesUnsubscribe();
    };
  }, [activeNotebook]);

  // --- Actions ---
  const createNotebook = async () => {
    if (!user || !newTitle.trim()) return;
    try {
      await addDoc(collection(db, 'notebooks'), {
        title: newTitle.trim(),
        userId: user.uid,
        createdAt: serverTimestamp(),
      });
      setNewTitle('');
      setIsCreating(false);
    } catch (err) {
      setError('Failed to create notebook.');
    }
  };

  const deleteNotebook = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'notebooks', id));
      if (activeNotebook?.id === id) setActiveNotebook(null);
      setDeleteConfirmId(null);
    } catch (err) {
      setError('Failed to delete notebook.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeNotebook || !user || !e.target.files?.[0]) return;
    const file = e.target.files[0];
    setIsUploading(true);

    try {
      let content = '';
      if (file.type === 'application/pdf') {
        content = await extractTextFromPdf(file);
      } else {
        content = await file.text();
      }

      await addDoc(collection(db, 'notebooks', activeNotebook.id, 'sources'), {
        title: file.name,
        content,
        type: file.type === 'application/pdf' ? 'pdf' : 'text',
        userId: user.uid,
        notebookId: activeNotebook.id,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
      setError('Failed to upload file.');
    } finally {
      setIsUploading(false);
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activeNotebook || isSending) return;

    const text = inputText;
    setInputText('');
    setIsSending(true);

    try {
      // Add user message
      await addDoc(collection(db, 'notebooks', activeNotebook.id, 'messages'), {
        role: 'user',
        text,
        notebookId: activeNotebook.id,
        createdAt: serverTimestamp(),
      });

      // Get AI response
      const history = messages.map(m => ({ role: m.role, text: m.text }));
      const responseText = await chatWithSources(text, sources, history);

      // Add model message
      await addDoc(collection(db, 'notebooks', activeNotebook.id, 'messages'), {
        role: 'model',
        text: responseText,
        notebookId: activeNotebook.id,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
      setError('Failed to get AI response.');
    } finally {
      setIsSending(false);
    }
  };

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#F5F5F5]">
        <Loader2 className="w-8 h-8 animate-spin text-zinc-400" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-[#F5F5F5] p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white p-8 rounded-3xl shadow-sm border border-zinc-100 text-center"
        >
          <div className="w-16 h-16 bg-zinc-900 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Book className="text-white w-8 h-8" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 mb-2">NotebookLM</h1>
          <p className="text-zinc-500 mb-8">Your personal research assistant. Upload documents and chat with them using Gemini.</p>
          <button 
            onClick={login}
            className="w-full py-3 px-4 bg-zinc-900 text-white rounded-xl font-medium hover:bg-zinc-800 transition-colors flex items-center justify-center gap-2"
          >
            Sign in with Google
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="h-screen flex bg-[#F5F5F5] overflow-hidden relative">
      {/* --- Sidebar (Notebook List) --- */}
      <AnimatePresence mode="wait">
        {!activeNotebook ? (
          <motion.div 
            key="list"
            initial={{ x: -300, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -300, opacity: 0 }}
            className="w-full max-w-4xl mx-auto p-8 overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-12">
              <div>
                <h1 className="text-4xl font-bold tracking-tight text-zinc-900">My Notebooks</h1>
                <p className="text-zinc-500 mt-1">Select a notebook to start researching.</p>
              </div>
              <div className="flex items-center gap-4">
                <button 
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsCreating(true);
                  }}
                  className="flex items-center gap-2 bg-zinc-900 text-white px-6 py-3 rounded-full font-medium hover:bg-zinc-800 transition-all shadow-md active:scale-95"
                >
                  <Plus size={20} />
                  New Notebook
                </button>
                <button onClick={logout} className="p-3 text-zinc-400 hover:text-zinc-900 transition-colors">
                  <LogOut size={20} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {notebooks.map((notebook) => (
                <motion.div
                  key={notebook.id}
                  whileHover={{ y: -4 }}
                  onClick={() => setActiveNotebook(notebook)}
                  className="group relative bg-white p-6 rounded-3xl border border-zinc-100 shadow-sm hover:shadow-md transition-all cursor-pointer"
                >
                  <div className="w-12 h-12 bg-zinc-50 rounded-xl flex items-center justify-center mb-4 group-hover:bg-zinc-900 group-hover:text-white transition-colors">
                    <Book size={24} />
                  </div>
                  <h3 className="text-lg font-semibold text-zinc-900 mb-1">{notebook.title}</h3>
                  <p className="text-xs text-zinc-400 uppercase tracking-wider font-mono">
                    {notebook.createdAt?.toDate().toLocaleDateString() || 'Just now'}
                  </p>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirmId(notebook.id);
                    }}
                    className="absolute top-4 right-4 p-2 text-zinc-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 size={16} />
                  </button>
                </motion.div>
              ))}
            </div>
          </motion.div>
        ) : (
          /* --- Notebook View --- */
          <motion.div 
            key="view"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex w-full h-full"
          >
            {/* Sources Sidebar */}
            <div className="w-80 bg-white border-r border-zinc-100 flex flex-col">
              <div className="p-6 border-bottom border-zinc-100">
                <button 
                  onClick={() => setActiveNotebook(null)}
                  className="flex items-center gap-2 text-zinc-400 hover:text-zinc-900 transition-colors mb-6 text-sm font-medium"
                >
                  <ChevronLeft size={16} />
                  Back to Notebooks
                </button>
                <h2 className="text-xl font-bold text-zinc-900 truncate">{activeNotebook.title}</h2>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-widest">Sources</h3>
                  <label className="cursor-pointer p-1.5 bg-zinc-50 rounded-lg hover:bg-zinc-100 transition-colors">
                    <Plus size={14} className="text-zinc-600" />
                    <input type="file" className="hidden" onChange={handleFileUpload} accept=".pdf,.txt" />
                  </label>
                </div>

                <div className="space-y-3">
                  {sources.map(source => (
                    <div key={source.id} className="p-3 bg-zinc-50 rounded-xl border border-zinc-100 flex items-start gap-3 group">
                      <FileText size={18} className="text-zinc-400 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-zinc-900 truncate">{source.title}</p>
                        <p className="text-[10px] text-zinc-400 uppercase font-mono">{source.type}</p>
                      </div>
                    </div>
                  ))}
                  {isUploading && (
                    <div className="p-3 bg-zinc-50 rounded-xl border border-zinc-100 flex items-center gap-3 animate-pulse">
                      <Loader2 size={18} className="text-zinc-400 animate-spin" />
                      <p className="text-sm text-zinc-400">Uploading...</p>
                    </div>
                  )}
                  {sources.length === 0 && !isUploading && (
                    <div className="text-center py-12">
                      <div className="w-12 h-12 bg-zinc-50 rounded-full flex items-center justify-center mx-auto mb-4">
                        <Upload size={20} className="text-zinc-300" />
                      </div>
                      <p className="text-xs text-zinc-400">No sources yet.<br/>Upload a PDF or text file.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Chat Area */}
            <div className="flex-1 flex flex-col bg-white">
              <div className="flex-1 overflow-y-auto p-8 space-y-8">
                {messages.length === 0 && (
                  <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
                    <div className="w-16 h-16 bg-zinc-50 rounded-3xl flex items-center justify-center mb-6">
                      <Send size={32} className="text-zinc-200" />
                    </div>
                    <h2 className="text-2xl font-bold text-zinc-900 mb-2">Ask your notebook</h2>
                    <p className="text-zinc-500">Ask questions about your uploaded documents. Gemini will analyze them and provide cited answers.</p>
                  </div>
                )}
                {messages.map((message) => (
                  <div 
                    key={message.id} 
                    className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div className={`max-w-[80%] ${message.role === 'user' ? 'bg-zinc-900 text-white p-4 rounded-2xl rounded-tr-none' : 'bg-zinc-50 p-6 rounded-3xl rounded-tl-none'}`}>
                      <div className="prose prose-sm max-w-none prose-zinc dark:prose-invert">
                        <ReactMarkdown>{message.text}</ReactMarkdown>
                      </div>
                    </div>
                  </div>
                ))}
                {isSending && (
                  <div className="flex justify-start">
                    <div className="bg-zinc-50 p-6 rounded-3xl rounded-tl-none flex items-center gap-3">
                      <Loader2 size={18} className="animate-spin text-zinc-400" />
                      <p className="text-sm text-zinc-500">Gemini is thinking...</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Input */}
              <div className="p-8 bg-white border-t border-zinc-100">
                <form onSubmit={sendMessage} className="max-w-3xl mx-auto relative">
                  <input
                    type="text"
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder={sources.length > 0 ? "Ask a question about your sources..." : "Upload sources to start chatting"}
                    disabled={sources.length === 0 || isSending}
                    className="w-full bg-zinc-50 border border-zinc-100 rounded-2xl py-4 pl-6 pr-14 focus:outline-none focus:ring-2 focus:ring-zinc-900/5 transition-all disabled:opacity-50"
                  />
                  <button 
                    type="submit"
                    disabled={!inputText.trim() || isSending || sources.length === 0}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 bg-zinc-900 text-white rounded-xl hover:bg-zinc-800 transition-colors disabled:opacity-50 disabled:bg-zinc-400"
                  >
                    <Send size={20} />
                  </button>
                </form>
                <p className="text-center text-[10px] text-zinc-400 mt-4 uppercase tracking-widest font-mono">
                  Powered by Gemini 3 Flash
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* --- Modals (Rendered at the end for highest z-index) --- */}
      {/* Error Toast */}
      <AnimatePresence>
        {error && (
          <motion.div 
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[100] bg-red-500 text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 pointer-events-auto"
          >
            <p className="text-sm font-medium">{error}</p>
            <button onClick={() => setError(null)} className="hover:opacity-70 p-1">
              <Plus className="rotate-45" size={18} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteConfirmId && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm pointer-events-auto">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white p-8 rounded-3xl shadow-2xl max-w-sm w-full text-center"
            >
              <h3 className="text-xl font-bold mb-2">Delete Notebook?</h3>
              <p className="text-zinc-500 mb-8 text-sm">This action cannot be undone. All sources and messages will be lost.</p>
              <div className="flex gap-3">
                <button 
                  onClick={() => setDeleteConfirmId(null)}
                  className="flex-1 py-3 bg-zinc-100 text-zinc-600 rounded-xl font-medium hover:bg-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => deleteNotebook(deleteConfirmId)}
                  className="flex-1 py-3 bg-red-500 text-white rounded-xl font-medium hover:bg-red-600 transition-colors"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create Notebook Modal */}
      <AnimatePresence>
        {isCreating && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm pointer-events-auto">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white p-8 rounded-3xl shadow-2xl max-w-md w-full"
            >
              <h3 className="text-2xl font-bold mb-6">New Notebook</h3>
              <input 
                autoFocus
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Enter notebook title..."
                onKeyDown={(e) => e.key === 'Enter' && createNotebook()}
                className="w-full bg-zinc-50 border border-zinc-100 rounded-2xl py-4 px-6 mb-8 focus:outline-none focus:ring-2 focus:ring-zinc-900/5"
              />
              <div className="flex gap-3">
                <button 
                  onClick={() => { setIsCreating(false); setNewTitle(''); }}
                  className="flex-1 py-3 bg-zinc-100 text-zinc-600 rounded-xl font-medium hover:bg-zinc-200 transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={createNotebook}
                  disabled={!newTitle.trim()}
                  className="flex-1 py-3 bg-zinc-900 text-white rounded-xl font-medium hover:bg-zinc-800 transition-colors disabled:opacity-50"
                >
                  Create
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
