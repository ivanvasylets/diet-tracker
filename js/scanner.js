// Camera barcode scanning. Uses the browser's built-in BarcodeDetector where available (Chrome on Android/macOS),
// otherwise loads a drop-in replacement (zxing-wasm) from jsDelivr the first time it's needed.

const POLYFILL_URL = "https://cdn.jsdelivr.net/npm/barcode-detector@3/dist/es/ponyfill.min.js";
const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];
const SCAN_INTERVAL_MS = 250;

let stream = null;
let timer = null;

async function createDetector() {
    let Detector = window.BarcodeDetector;
    if (!Detector) {
        const module = await import(POLYFILL_URL);
        Detector = module.BarcodeDetector;
    }
    return new Detector({ formats: FORMATS });
}

export async function startScan(video, onCode) {
    stopScan(video);

    const detector = await createDetector();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    video.srcObject = stream;
    await video.play();

    const scanFrame = async () => {
        if (!stream) {
            return;
        }
        const codes = await detector.detect(video).catch(() => []);
        if (codes.length > 0) {
            stopScan(video);
            onCode(codes[0].rawValue);
            return;
        }
        timer = setTimeout(scanFrame, SCAN_INTERVAL_MS);
    };
    scanFrame();
}

export function stopScan(video) {
    clearTimeout(timer);
    if (stream) {
        stream.getTracks().forEach(track => track.stop());
        stream = null;
    }
    video.srcObject = null;
}

export function isScanning() {
    return stream !== null;
}
