export async function extractTextFromPdf(file: File): Promise<string> {
  try {
    // Import pdfjs-dist
    const pdfjsLib = await import('pdfjs-dist');
    
    // Set worker source using the version from the library
    if (typeof window !== 'undefined') {
      // Use the local worker if possible, or a reliable CDN
      pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
    }

    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ 
      data: arrayBuffer,
      useWorkerFetch: true,
      isEvalSupported: false,
    });
    
    const pdf = await loadingTask.promise;
    let fullText = '';

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => item.str)
        .join(' ');
      fullText += pageText + '\n';
    }

    return fullText;
  } catch (error: any) {
    console.error('Error extracting text from PDF:', error);
    // Provide more specific error message if possible
    const message = error?.message || 'Unknown error';
    throw new Error(`Failed to parse PDF file: ${message}`);
  }
}
