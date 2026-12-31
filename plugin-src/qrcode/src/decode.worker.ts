import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader'

interface DecodeRequest {
  id: number
  bytes: Uint8Array
  wasmUrl: string
}

let preparedWasmUrl = ''

self.onmessage = async (event: MessageEvent<DecodeRequest>) => {
  const { id, bytes, wasmUrl } = event.data
  try {
    if (preparedWasmUrl !== wasmUrl) {
      prepareZXingModule({
        overrides: {
          locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path)
        },
        equalityFn: Object.is
      })
      preparedWasmUrl = wasmUrl
    }
    const results = await readBarcodes(bytes, {
      formats: ['QRCode'],
      tryHarder: true,
      tryRotate: true,
      tryInvert: true,
      tryDownscale: true,
      maxNumberOfSymbols: 8
    })
    const texts = results.filter((item) => item.isValid !== false && item.text).map((item) => item.text)
    ;(self as unknown as Worker).postMessage({ id, ok: true, texts })
  } catch (error) {
    ;(self as unknown as Worker).postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    })
  }
}
