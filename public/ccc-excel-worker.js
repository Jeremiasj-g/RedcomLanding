/* Uses the same pinned Excel engine as the dashboard. No file data leaves the browser. */
self.onmessage = ({data}) => {
  try {
    if (!self.XLSX) importScripts('https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js');
    const workbook = self.XLSX.read(new Uint8Array(data), {type:'array',cellDates:true});
    self.postMessage({workbook});
  } catch (error) {
    self.postMessage({error:String(error?.message || error)});
  }
};
