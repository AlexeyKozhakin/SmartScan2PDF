const imageUpload = document.getElementById("imageUpload");
const alphaSlider = document.getElementById("alpha");
const alphaValue = document.getElementById("alphaValue");
const convertBtn = document.getElementById("convertBtn");
const imagesContainer = document.getElementById("imagesContainer");
const imagesPlaceholder = document.getElementById("imagesPlaceholder");
const resultArea = document.getElementById("resultArea");
const statusMessage = document.getElementById("statusMessage");
const totalSizeEl = document.getElementById("totalSize");
const fileCountEl = document.getElementById("fileCount");

let imageStates = [];
let processingTimeout = null;
let manualDownloadUrl = null;

const QUALITY_MIN = 0.3;
const QUALITY_MAX = 1;
const PAGE_WIDTH = 595.28; // A4 portrait size in points
const PAGE_HEIGHT = 841.89;
const PAGE_MARGIN = 36;

alphaSlider.addEventListener("input", () => {
    alphaValue.innerText = alphaSlider.value;
    queueProcessing();
});

imageUpload.addEventListener("change", async (event) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) {
        resetWorkspace();
        return;
    }

    statusMessage.innerText = "Загружаем изображения...";

    try {
        const loaded = await Promise.all(files.map(readFileAsImage));
        imageStates = loaded.map((imageData, idx) => createImageState(imageData, idx));
        renderImageCards();
        await processImages();
        statusMessage.innerText = "Изображения готовы к созданию PDF.";
    } catch (err) {
        console.error(err);
        statusMessage.innerText = "Не удалось загрузить некоторые файлы. Проверьте формат.";
    }
});

convertBtn.addEventListener("click", async () => {
    if (!imageStates.length) {
        statusMessage.innerText = "Сначала загрузите хотя бы одно изображение.";
        return;
    }

    await processImages();

    try {
        toggleConvertButton(true, "Создаем PDF...");
        statusMessage.innerText = "Формируем PDF...";

        const pdfBlob = generatePdfBlob(imageStates);
        triggerDownload(pdfBlob, "SmartScan.pdf");
        resultArea.innerHTML = '<p class="success">✅ PDF создан. Если скачивание не началось автоматически, используйте ссылку ниже.</p>';
        const downloadLink = document.createElement("a");
        if (manualDownloadUrl) {
            URL.revokeObjectURL(manualDownloadUrl);
        }
        manualDownloadUrl = URL.createObjectURL(pdfBlob);
        downloadLink.href = manualDownloadUrl;
        downloadLink.download = "SmartScan.pdf";
        downloadLink.innerText = "Скачать PDF вручную";
        downloadLink.className = "manual-link";
        resultArea.appendChild(downloadLink);
        statusMessage.innerText = "Готово! Все изображения объединены в один файл.";
    } catch (err) {
        console.error(err);
        resultArea.innerHTML = '<p class="error">Не удалось создать PDF. Попробуйте снова.</p>';
        statusMessage.innerText = err.message;
    } finally {
        toggleConvertButton(false);
    }
});

function resetWorkspace() {
    imageStates = [];
    imagesContainer.innerHTML = "";
    imagesContainer.appendChild(imagesPlaceholder);
    totalSizeEl.innerText = "0 Б";
    fileCountEl.innerText = "0";
    statusMessage.innerText = "";
    resultArea.innerHTML = '<p class="placeholder">Здесь появится статус обработки и ссылка на скачивание PDF</p>';
    toggleConvertButton(false);
}

function queueProcessing() {
    if (!imageStates.length) {
        return;
    }

    if (processingTimeout) {
        clearTimeout(processingTimeout);
    }

    processingTimeout = setTimeout(() => {
        processImages();
    }, 250);
}

async function processImages() {
    if (!imageStates.length) {
        return;
    }

    toggleConvertButton(true, "Пересчитываем...");
    statusMessage.innerText = "Пересчитываем размеры и качество...";

    await Promise.all(imageStates.map((state) => renderImage(state)));
    updateSummary();
    toggleConvertButton(false);
    statusMessage.innerText = "Изображения готовы к созданию PDF.";
}

function readFileAsImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => resolve({ file, img });
            img.onerror = reject;
            img.src = reader.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function createImageState(imageData, idx) {
    return {
        id: `${Date.now()}-${idx}`,
        name: imageData.file.name,
        originalWidth: imageData.img.width,
        originalHeight: imageData.img.height,
        img: imageData.img,
        quality: 0.75,
        processedDataUrl: null,
        processedWidth: imageData.img.width,
        processedHeight: imageData.img.height,
        sizeBytes: 0,
    };
}

function renderImageCards() {
    imagesContainer.innerHTML = "";
    if (!imageStates.length) {
        imagesContainer.appendChild(imagesPlaceholder);
        return;
    }

    imageStates.forEach((state) => {
        const card = document.createElement("div");
        card.className = "image-card";

        const preview = document.createElement("img");
        preview.alt = state.name;
        preview.src = state.img.src;

        const title = document.createElement("p");
        title.className = "image-name";
        title.innerText = state.name;

        const dims = document.createElement("p");
        dims.className = "image-dims";
        dims.innerText = `${state.originalWidth}×${state.originalHeight}px`;

        const qualityLabel = document.createElement("label");
        qualityLabel.innerHTML = `Качество: <span class="quality-value">${Math.round(state.quality * 100)}</span>%`;

        const qualitySlider = document.createElement("input");
        qualitySlider.type = "range";
        qualitySlider.min = QUALITY_MIN;
        qualitySlider.max = QUALITY_MAX;
        qualitySlider.step = 0.05;
        qualitySlider.value = state.quality;
        qualitySlider.addEventListener("input", () => {
            state.quality = parseFloat(qualitySlider.value);
            qualityLabel.querySelector(".quality-value").innerText = Math.round(state.quality * 100);
            queueProcessing();
        });

        const sizeInfo = document.createElement("p");
        sizeInfo.className = "image-size";
        sizeInfo.innerText = "Размер рассчитывается...";

        state.cardElements = { sizeInfo };

        card.appendChild(preview);
        card.appendChild(title);
        card.appendChild(dims);
        card.appendChild(qualityLabel);
        card.appendChild(qualitySlider);
        card.appendChild(sizeInfo);
        imagesContainer.appendChild(card);
    });

    fileCountEl.innerText = imageStates.length;
}

async function renderImage(state) {
    return new Promise((resolve) => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        const scale = parseFloat(alphaSlider.value);

        const width = Math.max(1, Math.round(state.originalWidth * scale));
        const height = Math.max(1, Math.round(state.originalHeight * scale));

        canvas.width = width;
        canvas.height = height;

        ctx.drawImage(state.img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", state.quality);
        const sizeBytes = dataUrlToBytes(dataUrl);

        state.processedDataUrl = dataUrl;
        state.processedWidth = width;
        state.processedHeight = height;
        state.sizeBytes = sizeBytes;

        if (state.cardElements?.sizeInfo) {
            state.cardElements.sizeInfo.innerText = `Оценочный размер: ${formatBytes(sizeBytes)}`;
        }

        resolve();
    });
}

function updateSummary() {
    const totalBytes = imageStates.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
    totalSizeEl.innerText = formatBytes(totalBytes);
    fileCountEl.innerText = imageStates.length;
}

function toggleConvertButton(disabled, text) {
    convertBtn.disabled = disabled;
    convertBtn.innerText = text || "🚀 Создать PDF";
}

function dataUrlToBytes(dataUrl) {
    const base64 = dataUrl.split(",")[1] || "";
    const padding = (base64.match(/=+$/) || [""])[0].length;
    return Math.round(base64.length * 0.75) - padding;
}

function formatBytes(bytes) {
    if (!bytes) return "0 Б";
    const units = ["Б", "КБ", "МБ", "ГБ"];
    let i = 0;
    let value = bytes;
    while (value >= 1024 && i < units.length - 1) {
        value /= 1024;
        i++;
    }
    return `${value.toFixed(value < 10 && i ? 1 : 0)} ${units[i]}`;
}

function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function generatePdfBlob(states) {
    const encoder = new TextEncoder();
    const objects = [];

    function addObject(writer) {
        const id = objects.length + 1;
        objects.push({ id, writer });
        return id;
    }

    const pageIds = [];
    let pagesId;
    const catalogId = addObject((write) => {
        write(`<< /Type /Catalog /Pages ${pagesId} 0 R >>\n`);
    });
    pagesId = addObject((write) => {
        const kids = pageIds.map((id) => `${id} 0 R`).join(" ");
        write(`<< /Type /Pages /Kids [${kids}] /Count ${pageIds.length} >>\n`);
    });

    states.forEach((state, index) => {
        if (!state.processedDataUrl) {
            throw new Error("Некоторые изображения не обработаны.");
        }

        const imageBytes = dataUrlToUint8Array(state.processedDataUrl);
        const imageObjId = addObject((write) => {
            write(`<< /Type /XObject /Subtype /Image /Width ${state.processedWidth} /Height ${state.processedHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imageBytes.length} >>\n`);
            write("stream\n");
            write(imageBytes);
            write("\nendstream\n");
        });

        const fit = calculateFit(state.processedWidth, state.processedHeight);
        const contentString = `q\n${fit.renderWidth} 0 0 ${fit.renderHeight} ${fit.offsetX} ${fit.offsetY} cm\n/Im${index} Do\nQ\n`;
        const contentBytes = encoder.encode(contentString);
        const contentObjId = addObject((write) => {
            write(`<< /Length ${contentBytes.length} >>\n`);
            write("stream\n");
            write(contentBytes);
            write("\nendstream\n");
        });

        const pageObjId = addObject((write) => {
            write(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${PAGE_HEIGHT.toFixed(2)}] /Resources << /XObject << /Im${index} ${imageObjId} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${contentObjId} 0 R >>\n`);
        });

        pageIds.push(pageObjId);
    });

    const chunks = [];
    let length = 0;
    const offsets = new Array(objects.length + 1).fill(0);

    function append(data) {
        if (typeof data === "string") {
            const bytes = encoder.encode(data);
            chunks.push(bytes);
            length += bytes.length;
        } else if (data instanceof Uint8Array) {
            chunks.push(data);
            length += data.length;
        }
    }

    append("%PDF-1.4\n");

    objects.forEach((obj) => {
        offsets[obj.id] = length;
        append(`${obj.id} 0 obj\n`);
        obj.writer(append);
        append("endobj\n");
    });

    const xrefStart = length;
    append(`xref\n0 ${objects.length + 1}\n`);
    append("0000000000 65535 f \n");
    for (let i = 1; i <= objects.length; i++) {
        append(`${offsets[i].toString().padStart(10, "0")} 00000 n \n`);
    }
    append(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

    const pdfBytes = new Uint8Array(length);
    let offset = 0;
    chunks.forEach((chunk) => {
        pdfBytes.set(chunk, offset);
        offset += chunk.length;
    });

    return new Blob([pdfBytes], { type: "application/pdf" });
}

function dataUrlToUint8Array(dataUrl) {
    const base64 = dataUrl.split(",")[1];
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

function calculateFit(width, height) {
    const ratio = height / width;
    let renderWidth = PAGE_WIDTH - PAGE_MARGIN * 2;
    let renderHeight = renderWidth * ratio;

    if (renderHeight > PAGE_HEIGHT - PAGE_MARGIN * 2) {
        renderHeight = PAGE_HEIGHT - PAGE_MARGIN * 2;
        renderWidth = renderHeight / ratio;
    }

    return {
        renderWidth: renderWidth.toFixed(2),
        renderHeight: renderHeight.toFixed(2),
        offsetX: ((PAGE_WIDTH - renderWidth) / 2).toFixed(2),
        offsetY: ((PAGE_HEIGHT - renderHeight) / 2).toFixed(2),
    };
}

// Первичная инициализация
resetWorkspace();

window.addEventListener("beforeunload", () => {
    if (manualDownloadUrl) {
        URL.revokeObjectURL(manualDownloadUrl);
    }
});
