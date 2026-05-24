import { env, SamModel, AutoProcessor, RawImage } from './lib/transformers.min.js';

// Configuration
env.allowLocalModels = false; // We use Hugging Face Hub
const MODEL_ID = 'Xenova/slimsam-77-uniform';

let model = null;
let processor = null;
let originalImage = null;
let currentMask = null;

// UI Elements
const loadingOverlay = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const appContainer = document.querySelector('.app-container');
const btnCancel = document.getElementById('btn-cancel');
const btnSave = document.getElementById('btn-save');
const imageCanvas = document.getElementById('image-canvas');
const maskCanvas = document.getElementById('mask-canvas');
const pointsCanvas = document.getElementById('points-canvas');
const imageCtx = imageCanvas.getContext('2d');
const maskCtx = maskCanvas.getContext('2d');
const pointsCtx = pointsCanvas.getContext('2d');

// Mode and State
let currentMode = 'new'; // 'new', 'add', 'remove'
let currentPoints = [];
let currentLabels = [];
let isInverted = false;
let currentRawMaskData = null;

// Toolbar Buttons
const btnModeNew = document.getElementById('btn-mode-new');
const btnModeAdd = document.getElementById('btn-mode-add');
const btnModeRemove = document.getElementById('btn-mode-remove');
const btnInvert = document.getElementById('btn-invert');
const btnClear = document.getElementById('btn-clear');

let imageWidth, imageHeight;

// Parse query params
const params = new URLSearchParams(window.location.search);
const imgSrc = params.get('img');

async function initialize() {
    try {
        // 1. Fetch image bypassing CORS using extension permissions
        const response = await fetch(imgSrc);
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        
        // Load image into an Image object
        const img = new Image();
        img.src = objectUrl;
        await new Promise((resolve) => {
            img.onload = resolve;
        });

        // 2. Set canvas dimensions
        // To prevent massive images from crashing the browser or model, we scale down if necessary.
        const MAX_WIDTH = 1024;
        const MAX_HEIGHT = 1024;
        let scale = 1;
        if (img.width > MAX_WIDTH || img.height > MAX_HEIGHT) {
            scale = Math.min(MAX_WIDTH / img.width, MAX_HEIGHT / img.height);
        }
        
        imageWidth = Math.floor(img.width * scale);
        imageHeight = Math.floor(img.height * scale);
        
        imageCanvas.width = imageWidth;
        imageCanvas.height = imageHeight;
        maskCanvas.width = imageWidth;
        maskCanvas.height = imageHeight;
        pointsCanvas.width = imageWidth;
        pointsCanvas.height = imageHeight;
        
        // Draw image
        imageCtx.drawImage(img, 0, 0, imageWidth, imageHeight);
        
        // Load into RawImage for the model
        originalImage = await RawImage.fromURL(objectUrl);

        // 3. Load Model and Processor
        loadingText.innerText = "Downloading Model... (Takes a moment on first run)";
        model = await SamModel.from_pretrained(MODEL_ID, { dtype: "q8" });
        processor = await AutoProcessor.from_pretrained(MODEL_ID);

        // Remove loading overlay and show app
        loadingOverlay.style.display = 'none';
        appContainer.style.display = 'flex';

    } catch (e) {
        console.error("Initialization error:", e);
        loadingText.innerText = "Error loading. Check console.";
    }
}

// Handle mode switching
function setActiveMode(mode) {
    currentMode = mode;
    document.querySelectorAll('.btn-mode').forEach(btn => btn.classList.remove('active'));
    if (mode === 'new') btnModeNew.classList.add('active');
    if (mode === 'add') btnModeAdd.classList.add('active');
    if (mode === 'remove') btnModeRemove.classList.add('active');
}

btnModeNew.addEventListener('click', () => setActiveMode('new'));
btnModeAdd.addEventListener('click', () => setActiveMode('add'));
btnModeRemove.addEventListener('click', () => setActiveMode('remove'));

btnInvert.addEventListener('click', () => {
    isInverted = !isInverted;
    btnInvert.classList.toggle('active', isInverted);
    applyMaskState();
});

btnClear.addEventListener('click', () => {
    currentPoints = [];
    currentLabels = [];
    currentMask = null;
    currentRawMaskData = null;
    isInverted = false;
    btnInvert.classList.remove('active');
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    pointsCtx.clearRect(0, 0, pointsCanvas.width, pointsCanvas.height);
    btnSave.disabled = true;
});

// Handle clicking on the image
imageCanvas.addEventListener('click', async (e) => {
    if (!model || !processor) return;

    // Get click coordinates relative to the canvas
    const rect = imageCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Scale coordinates back to original image size for the processor
    const scaleX = originalImage.width / imageWidth;
    const scaleY = originalImage.height / imageHeight;
    
    const processorX = x * scaleX;
    const processorY = y * scaleY;

    if (currentMode === 'new') {
        currentPoints = [[processorX, processorY]];
        currentLabels = [1];
    } else if (currentMode === 'add') {
        currentPoints.push([processorX, processorY]);
        currentLabels.push(1);
    } else if (currentMode === 'remove') {
        currentPoints.push([processorX, processorY]);
        currentLabels.push(0);
    }
    
    drawPoints();

    // Prepare inputs as nested arrays for the model (batch size 1, point batch size 1)
    const inputPoints = [[currentPoints]];
    const inputLabels = [[currentLabels]];

    loadingOverlay.style.display = 'flex';
    loadingOverlay.style.background = 'transparent';
    loadingText.innerText = "";
    document.querySelector('.spinner').style.display = 'none';

    try {
        // Run inference
        const inputs = await processor(originalImage, {
            input_points: inputPoints,
            input_labels: inputLabels
        });
        const outputs = await model(inputs);
        const masks = await processor.post_process_masks(
            outputs.pred_masks, 
            inputs.original_sizes, 
            inputs.reshaped_input_sizes
        );

        // The masks result is an array of Tensors [Tensor]
        const maskTensor = masks[0]; 
        const mHeight = maskTensor.dims[2] || maskTensor.dims[0];
        const mWidth = maskTensor.dims[3] || maskTensor.dims[1];
        const maskStride = mHeight * mWidth;
        
        // Save the raw unadulterated mask data for toggling
        currentRawMaskData = new Uint8Array(maskTensor.data.subarray(0, maskStride));
        currentMask = maskTensor;
        
        applyMaskState();
    } catch (err) {
        console.error("Inference error:", err);
    } finally {
        loadingOverlay.style.display = 'none';
        loadingOverlay.style.background = 'rgba(15, 23, 42, 0.85)';
        document.querySelector('.spinner').style.display = 'block';
    }
});

function applyMaskState() {
    if (!currentMask || !currentRawMaskData) return;
    
    const maskData = currentMask.data;
    const mHeight = currentMask.dims[2] || currentMask.dims[0];
    const mWidth = currentMask.dims[3] || currentMask.dims[1];
    const maskStride = mHeight * mWidth;
    
    // 1. Reset to the raw model output
    for (let i = 0; i < maskStride; i++) {
        maskData[i] = currentRawMaskData[i];
    }
    
    // 2. Apply Inversion and Erosion
    if (isInverted) {
        // Invert
        for (let i = 0; i < maskStride; i++) {
            maskData[i] = maskData[i] > 0 ? 0 : 1;
        }
        
        // Erode by 2 pixels to remove background halo (outline)
        const temp = new Uint8Array(maskStride);
        const iterations = 2; // Shrink by 2 pixels
        
        for (let it = 0; it < iterations; it++) {
            temp.fill(0);
            for (let y = 1; y < mHeight - 1; y++) {
                for (let x = 1; x < mWidth - 1; x++) {
                    const idx = y * mWidth + x;
                    if (maskData[idx] > 0) {
                        // Keep pixel ONLY if all 4 neighbors are also part of the mask
                        if (maskData[idx - 1] > 0 &&
                            maskData[idx + 1] > 0 &&
                            maskData[idx - mWidth] > 0 &&
                            maskData[idx + mWidth] > 0) {
                            temp[idx] = 1;
                        }
                    }
                }
            }
            for (let i = 0; i < maskStride; i++) {
                maskData[i] = temp[i];
            }
        }
    }
    
    drawMask(currentMask);
    btnSave.disabled = false;
}

function drawPoints() {
    pointsCtx.clearRect(0, 0, pointsCanvas.width, pointsCanvas.height);
    
    const scaleX = imageWidth / originalImage.width;
    const scaleY = imageHeight / originalImage.height;

    for (let i = 0; i < currentPoints.length; i++) {
        const [px, py] = currentPoints[i];
        const label = currentLabels[i];
        
        const canvasX = px * scaleX;
        const canvasY = py * scaleY;
        
        pointsCtx.beginPath();
        pointsCtx.arc(canvasX, canvasY, 4, 0, 2 * Math.PI);
        if (label === 1) {
            pointsCtx.fillStyle = '#22c55e'; // Green for Add
            pointsCtx.strokeStyle = '#ffffff';
        } else {
            pointsCtx.fillStyle = '#ef4444'; // Red for Remove
            pointsCtx.strokeStyle = '#ffffff';
        }
        pointsCtx.fill();
        pointsCtx.lineWidth = 1.5;
        pointsCtx.stroke();
    }
}

function drawMask(mask) {
    maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    
    // mask is a Tensor of shape [1, num_masks, H, W]
    const maskData = mask.data;
    // The dimensions are usually [1, num_masks, H, W]
    const num_masks = mask.dims[1];
    const mHeight = mask.dims[2] || mask.dims[0]; // fallback if shape is [H, W]
    const mWidth = mask.dims[3] || mask.dims[1];
    
    // We only want the first mask (index 0) which is the first mHeight * mWidth elements
    const maskStride = mHeight * mWidth;
    
    const imageData = maskCtx.createImageData(imageWidth, imageHeight);
    
    for (let y = 0; y < imageHeight; y++) {
        for (let x = 0; x < imageWidth; x++) {
            // Map canvas pixel back to mask pixel
            const srcX = Math.floor(x * (mWidth / imageWidth));
            const srcY = Math.floor(y * (mHeight / imageHeight));
            
            const srcIdx = srcY * mWidth + srcX; // Index for the first mask
            const destIdx = (y * imageWidth + x) * 4;
            
            if (maskData[srcIdx] > 0) { // If it's part of the mask
                imageData.data[destIdx] = 139;     // R (Purple)
                imageData.data[destIdx + 1] = 92;  // G
                imageData.data[destIdx + 2] = 246; // B
                imageData.data[destIdx + 3] = 128; // Alpha (50%)
            } else {
                imageData.data[destIdx + 3] = 0;   // Transparent
            }
        }
    }
    
    maskCtx.putImageData(imageData, 0, 0);
}

btnSave.addEventListener('click', async () => {
    if (!currentMask) return;
    
    // Create a new canvas to hold the cut-out image
    const outCanvas = document.createElement('canvas');
    outCanvas.width = imageWidth;
    outCanvas.height = imageHeight;
    const outCtx = outCanvas.getContext('2d');
    
    outCtx.drawImage(imageCanvas, 0, 0);
    
    const imgData = outCtx.getImageData(0, 0, imageWidth, imageHeight);
    const maskData = currentMask.data;
    const mHeight = currentMask.dims[2] || currentMask.dims[0];
    const mWidth = currentMask.dims[3] || currentMask.dims[1];
    
    let minX = imageWidth, minY = imageHeight, maxX = 0, maxY = 0;
    
    // Apply mask and find bounding box
    for (let y = 0; y < imageHeight; y++) {
        for (let x = 0; x < imageWidth; x++) {
            const srcX = Math.floor(x * (mWidth / imageWidth));
            const srcY = Math.floor(y * (mHeight / imageHeight));
            const srcIdx = srcY * mWidth + srcX; // First mask
            const destIdx = (y * imageWidth + x) * 4;
            
            if (maskData[srcIdx] <= 0) {
                // Clear alpha for pixels outside mask
                imgData.data[destIdx + 3] = 0;
            } else {
                // Update bounding box
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    
    outCtx.putImageData(imgData, 0, 0);
    
    // Crop the canvas to the bounding box
    const cropWidth = maxX - minX + 1;
    const cropHeight = maxY - minY + 1;
    
    if (cropWidth > 0 && cropHeight > 0) {
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = cropWidth;
        cropCanvas.height = cropHeight;
        const cropCtx = cropCanvas.getContext('2d');
        
        cropCtx.drawImage(outCanvas, minX, minY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
        
        const dataUrl = cropCanvas.toDataURL('image/png');
        
        // Save to Chrome Storage
        const { segments = [] } = await chrome.storage.local.get('segments');
        segments.unshift(dataUrl); // Add to beginning
        
        // Keep max 5 segments
        if (segments.length > 5) {
            segments.length = 5;
        }
        
        await chrome.storage.local.set({ segments });
        
        // Open side panel
        await chrome.runtime.sendMessage({ action: 'open_side_panel' }).catch(() => {});
        
        // Provide visual feedback instead of closing
        const originalText = btnSave.innerText;
        btnSave.innerText = "Saved to Drawer!";
        btnSave.style.background = "#22c55e"; // Green success
        setTimeout(() => {
            btnSave.innerText = originalText;
            btnSave.style.background = "";
        }, 2000);
    }
});

btnCancel.addEventListener('click', closeExtension);

function closeExtension() {
    window.parent.postMessage({ action: 'close-web-scissor' }, '*');
}

// Start
initialize();
