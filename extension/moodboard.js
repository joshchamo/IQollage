const board = document.getElementById('board');
const btnMbCancel = document.getElementById('btn-mb-cancel');
const btnMbExport = document.getElementById('btn-mb-export');
const exportCanvas = document.getElementById('export-canvas');
const exportCtx = exportCanvas.getContext('2d');

let activeBoardItem = null;
let highestZIndex = 10;

function closeExtension() {
    window.parent.postMessage({ action: 'close-web-scissor' }, '*');
}

btnMbCancel.addEventListener('click', closeExtension);

// Listen for messages to add items from the sidepanel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'add_to_moodboard' && message.src) {
        addBoardItem(message.src);
    }
});

// Handle Drag and Drop from sidepanel
const boardContainer = document.querySelector('.board-container');

boardContainer.addEventListener('dragover', (e) => {
    e.preventDefault(); // Necessary to allow dropping
});

boardContainer.addEventListener('drop', (e) => {
    e.preventDefault();
    const src = e.dataTransfer.getData('text/plain');
    if (src && src.startsWith('data:image')) {
        addBoardItem(src, e.clientX, e.clientY);
    }
});

function addBoardItem(src, dropX, dropY) {
    const item = document.createElement('div');
    item.className = 'board-item';
    
    // Initial properties
    item.dataset.scale = 1;
    item.dataset.rotation = 0;
    
    const img = new Image();
    img.src = src;
    
    img.onload = () => {
        let w = img.width;
        let h = img.height;
        const MAX = 400;
        if (w > MAX || h > MAX) {
            const ratio = Math.min(MAX / w, MAX / h);
            w *= ratio;
            h *= ratio;
        }
        
        item.style.width = `${w}px`;
        item.style.height = `${h}px`;
        
        const boardRect = document.querySelector('.board-container').getBoundingClientRect();
        
        if (dropX !== undefined && dropY !== undefined) {
            // Place exactly where dropped, adjusting for board offsets
            const relativeX = dropX - boardRect.left;
            const relativeY = dropY - boardRect.top;
            item.style.left = `${relativeX - (w / 2)}px`;
            item.style.top = `${relativeY - (h / 2)}px`;
        } else {
            // Add a tiny random offset so multiple clicks don't stack perfectly invisibly
            const randomOffset = Math.floor(Math.random() * 40) - 20; 
            item.style.left = `${(boardRect.width / 2) - (w / 2) + randomOffset}px`;
            item.style.top = `${(boardRect.height / 2) - (h / 2) + randomOffset}px`;
        }
        
        item.style.zIndex = ++highestZIndex;
    };
    
    const hScale = document.createElement('div');
    hScale.className = 'handle handle-scale';
    
    const hRotate = document.createElement('div');
    hRotate.className = 'handle handle-rotate';
    
    const hDelete = document.createElement('div');
    hDelete.className = 'handle handle-delete';
    
    item.appendChild(img);
    item.appendChild(hScale);
    item.appendChild(hRotate);
    item.appendChild(hDelete);
    
    board.appendChild(item);
    
    makeActiveBoardItem(item);
    setupBoardInteractions(item, hScale, hRotate, hDelete);
}

function makeActiveBoardItem(item) {
    if (activeBoardItem) {
        activeBoardItem.classList.remove('active');
    }
    activeBoardItem = item;
    if (item) {
        item.classList.add('active');
        item.style.zIndex = ++highestZIndex;
    }
}

document.querySelector('.board-container').addEventListener('mousedown', (e) => {
    if (e.target.classList.contains('board-container') || e.target.classList.contains('board')) {
        makeActiveBoardItem(null);
    }
});

function setupBoardInteractions(item, hScale, hRotate, hDelete) {
    hDelete.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        item.remove();
        if (activeBoardItem === item) activeBoardItem = null;
    });

    let isDragging = false, isScaling = false, isRotating = false;
    let startX, startY, startLeft, startTop, startWidth, startHeight, startRotation, centerX, centerY;
    
    item.addEventListener('mousedown', (e) => {
        if (e.target === hScale || e.target === hRotate || e.target === hDelete) return;
        e.stopPropagation();
        makeActiveBoardItem(item);
        
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        startLeft = parseFloat(item.style.left || 0);
        startTop = parseFloat(item.style.top || 0);
    });

    hScale.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        makeActiveBoardItem(item);
        isScaling = true;
        startX = e.clientX;
        startWidth = parseFloat(item.style.width);
        startHeight = parseFloat(item.style.height);
    });

    hRotate.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        makeActiveBoardItem(item);
        isRotating = true;
        
        const rect = item.getBoundingClientRect();
        centerX = rect.left + rect.width / 2;
        centerY = rect.top + rect.height / 2;
        
        const dx = e.clientX - centerX;
        const dy = e.clientY - centerY;
        startRotation = Math.atan2(dy, dx) * (180 / Math.PI) - parseFloat(item.dataset.rotation || 0);
    });

    document.addEventListener('mousemove', (e) => {
        if (isDragging) {
            item.style.left = `${startLeft + (e.clientX - startX)}px`;
            item.style.top = `${startTop + (e.clientY - startY)}px`;
        } else if (isScaling) {
            const scaleFactor = (startWidth + (e.clientX - startX)) / startWidth;
            if (scaleFactor > 0.1) {
                item.style.width = `${startWidth * scaleFactor}px`;
                item.style.height = `${startHeight * scaleFactor}px`;
            }
        } else if (isRotating) {
            const angle = Math.atan2(e.clientY - centerY, e.clientX - centerX) * (180 / Math.PI);
            const newRotation = angle - startRotation;
            item.dataset.rotation = newRotation;
            item.style.transform = `rotate(${newRotation}deg)`;
        }
    });

    document.addEventListener('mouseup', () => {
        isDragging = false;
        isScaling = false;
        isRotating = false;
    });
}

btnMbExport.addEventListener('click', () => {
    const items = Array.from(document.querySelectorAll('.board-item'));
    if (items.length === 0) return;
    
    makeActiveBoardItem(null);
    
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    
    items.forEach(item => {
        const left = parseFloat(item.style.left);
        const top = parseFloat(item.style.top);
        const width = parseFloat(item.style.width);
        const height = parseFloat(item.style.height);
        const padding = Math.max(width, height) * 0.5;
        
        if (left - padding < minX) minX = left - padding;
        if (top - padding < minY) minY = top - padding;
        if (left + width + padding > maxX) maxX = left + width + padding;
        if (top + height + padding > maxY) maxY = top + height + padding;
    });
    
    const exportWidth = maxX - minX;
    const exportHeight = maxY - minY;
    
    exportCanvas.width = exportWidth;
    exportCanvas.height = exportHeight;
    exportCtx.clearRect(0, 0, exportWidth, exportHeight);
    
    items.sort((a, b) => parseInt(a.style.zIndex) - parseInt(b.style.zIndex));
    
    items.forEach(item => {
        const img = item.querySelector('img');
        const left = parseFloat(item.style.left);
        const top = parseFloat(item.style.top);
        const width = parseFloat(item.style.width);
        const height = parseFloat(item.style.height);
        const rotation = parseFloat(item.dataset.rotation || 0);
        
        exportCtx.save();
        const drawCenterX = (left - minX) + (width / 2);
        const drawCenterY = (top - minY) + (height / 2);
        exportCtx.translate(drawCenterX, drawCenterY);
        exportCtx.rotate((rotation * Math.PI) / 180);
        exportCtx.drawImage(img, -width / 2, -height / 2, width, height);
        exportCtx.restore();
    });
    
    const dataUrl = exportCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `moodboard-${Date.now()}.png`;
    a.click();
});
