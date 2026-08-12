let osmd = null;
let currentRenderer = null;
let currentHumdrumText = "";
let currentSourceName = "";
let currentSourceText = "";
let currentSourceType = "";

const fileInput = document.getElementById("fileInput");
const dropZone = document.getElementById("dropZone");
const score = document.getElementById("score");
const statusText = document.getElementById("status");
const zoomSlider = document.getElementById("zoomSlider");
const zoomValue = document.getElementById("zoomValue");
const fitButton = document.getElementById("fitButton");
const resetButton = document.getElementById("resetButton");
const convertButton = document.getElementById("convertButton");

function setStatus(message, isError = false) {
  statusText.textContent = message;
  statusText.style.color = isError ? "#b81f1f" : "#2e6f72";
}

function getOsmd() {
  if (!window.opensheetmusicdisplay || !window.opensheetmusicdisplay.OpenSheetMusicDisplay) {
    throw new Error("OpenSheetMusicDisplay library failed to load.");
  }

  if (!osmd) {
    osmd = new window.opensheetmusicdisplay.OpenSheetMusicDisplay(score, {
      autoResize: true,
      drawTitle: true,
      drawPartNames: true,
      backend: "svg",
      renderingMode: "default"
    });
  }

  return osmd;
}

function renderHumdrumPages(svgPages) {
  score.innerHTML = "";

  for (const svg of svgPages) {
    const wrapper = document.createElement("div");
    wrapper.className = "humdrum-page";
    wrapper.innerHTML = svg;
    score.appendChild(wrapper);
  }
}

function buildKernFilename(sourceName) {
  const baseName = sourceName ? sourceName.replace(/\.(musicxml|xml)$/i, "") : "score";
  return `${baseName}.krn`;
}

function downloadTextFile(text, filename) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function postJson(endpoint, payload) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  const responseText = await response.text();
  let data = {};

  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = { error: responseText };
    }
  }

  if (!response.ok) {
    const errorMessage = data.error || data.message || `Request failed with status ${response.status}`;
    const error = new Error(errorMessage);
    if (data.detail) {
      error.detail = data.detail;
    }
    if (data.details) {
      error.details = data.details;
    }
    throw error;
  }

  return data;
}

function formatServerError(error) {
  const message = error instanceof Error ? error.message : String(error || "Unknown conversion error.");
  const detail = error instanceof Error && typeof error.detail === "string" ? error.detail : "";
  const extraDetails = error instanceof Error && error.details && typeof error.details === "object" ? JSON.stringify(error.details) : "";

  if (message.includes("fetch") || message.includes("404") || message.includes("Failed to fetch")) {
    return "The local conversion server is not running. Start it with npm install and npm start, then open http://localhost:8080.";
  }

  if (detail && detail !== message) {
    return `${message} (${detail})`;
  }

  if (extraDetails) {
    return `${message} (${extraDetails})`;
  }

  return message;
}

function updateConversionControls() {
  if (convertButton) {
    convertButton.disabled = currentSourceType !== "musicxml" || !currentSourceText;
  }
}

async function convertXmlToKern(xmlText, sourceName) {
  try {
    setStatus(`Converting ${sourceName} to KERN...`);
    const response = await postJson("/convert", {
      xmlText,
      sourceName
    });

    const kernText = response.kernText;
    if (typeof kernText !== "string" || !kernText.trim()) {
      throw new Error("Server returned an empty KERN export.");
    }

    const filename = response.filename || buildKernFilename(sourceName);
    downloadTextFile(kernText, filename);
    setStatus(response.warning ? `Converted ${sourceName} to ${filename}. ${response.warning}` : `Converted ${sourceName} to ${filename}`);
  } catch (error) {
    setStatus(`Could not convert file: ${formatServerError(error)}`, true);
  }
}

async function loadMusicXmlScore(xmlText, sourceName) {
  try {
    currentSourceName = "";
    currentSourceText = "";
    currentSourceType = "";
    updateConversionControls();
    setStatus(`Loading ${sourceName}...`);
    const viewer = getOsmd();
    await viewer.load(xmlText);
    viewer.zoom = Number(zoomSlider.value) / 100;
    viewer.render();
    currentRenderer = "musicxml";
    currentHumdrumText = "";
    currentSourceName = sourceName;
    currentSourceText = xmlText;
    currentSourceType = "musicxml";
    updateConversionControls();
    setStatus(`Rendered ${sourceName}`);
  } catch (error) {
    currentSourceName = "";
    currentSourceText = "";
    currentSourceType = "";
    updateConversionControls();
    setStatus(`Could not load file: ${error.message}`, true);
  }
}

async function loadHumdrumScore(humdrumText, sourceName) {
  try {
    currentSourceName = "";
    currentSourceText = "";
    currentSourceType = "";
    updateConversionControls();
    setStatus(`Loading ${sourceName}...`);
    const response = await postJson("/render-humdrum", {
      humdrumText,
      sourceName,
      scale: Number(zoomSlider.value),
      pageWidth: Math.max(500, Math.round(score.clientWidth))
    });

    if (!Array.isArray(response.svgPages) || !response.svgPages.length) {
      throw new Error("Server returned no rendered Humdrum pages.");
    }

    renderHumdrumPages(response.svgPages);
    currentRenderer = "humdrum";
    currentHumdrumText = humdrumText;
    currentSourceName = sourceName;
    currentSourceText = "";
    currentSourceType = "humdrum";
    updateConversionControls();
    setStatus(`Rendered ${sourceName}`);
  } catch (error) {
    currentSourceName = "";
    currentSourceText = "";
    currentSourceType = "";
    updateConversionControls();
    setStatus(`Could not load file: ${formatServerError(error)}`, true);
  }
}

function looksLikeHumdrum(text) {
  return /^\s*\*\*kern\b/m.test(text);
}

async function handleFile(file) {
  if (!file) {
    return;
  }

  const fileText = await file.text();
  const isXml = /\.(musicxml|xml)$/i.test(file.name);
  const isHumdrum = /\.(krn|kern)$/i.test(file.name) || looksLikeHumdrum(fileText);

  if (isXml) {
    await loadMusicXmlScore(fileText, file.name);
    return;
  }

  if (isHumdrum) {
    await loadHumdrumScore(fileText, file.name);
    return;
  }

  setStatus("Please choose a .musicxml, .xml, .krn, or .kern file.", true);
}

function updateZoomDisplay() {
  zoomValue.textContent = `${zoomSlider.value}%`;
}

function renderWithCurrentZoom() {
  if (currentRenderer === "musicxml" && osmd) {
    osmd.zoom = Number(zoomSlider.value) / 100;
    osmd.render();
    return;
  }

  if (currentRenderer === "humdrum" && currentHumdrumText) {
    loadHumdrumScore(currentHumdrumText, currentSourceName || "score.krn");
  }
}

function fitToWidth() {
  if (!score.clientWidth) {
    return;
  }

  const firstSvg = score.querySelector("svg");
  if (!firstSvg) {
    return;
  }

  const renderedWidth = firstSvg.getBoundingClientRect().width;
  if (!renderedWidth) {
    return;
  }

  const currentZoom = Number(zoomSlider.value) / 100;
  const ratio = score.clientWidth / renderedWidth;
  const zoomPercent = Math.max(40, Math.min(200, Math.round(currentZoom * ratio * 100)));
  zoomSlider.value = String(zoomPercent);
  updateZoomDisplay();
  renderWithCurrentZoom();
}

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  await handleFile(file);
});

["dragenter", "dragover"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("active");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("active");
  });
});

dropZone.addEventListener("drop", async (event) => {
  const file = event.dataTransfer?.files?.[0];
  await handleFile(file);
});

zoomSlider.addEventListener("input", () => {
  updateZoomDisplay();
  renderWithCurrentZoom();
});

fitButton.addEventListener("click", () => {
  fitToWidth();
});

resetButton.addEventListener("click", () => {
  zoomSlider.value = "100";
  updateZoomDisplay();
  renderWithCurrentZoom();
});

if (convertButton) {
  convertButton.addEventListener("click", () => {
    if (currentSourceType !== "musicxml" || !currentSourceText) {
      setStatus("Load a MusicXML file before converting to KERN.", true);
      return;
    }

    convertXmlToKern(currentSourceText, currentSourceName || "score.xml");
  });
}

window.addEventListener("resize", () => {
  renderWithCurrentZoom();
});

updateZoomDisplay();
updateConversionControls();

if (window.location.protocol === "file:") {
  setStatus("Open this app from http://localhost:8080 with npm start so Humdrum conversion can run on the local server.", true);
}
