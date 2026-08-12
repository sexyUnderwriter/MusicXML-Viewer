import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import createVerovioModule from "verovio/wasm-hum";
import { VerovioToolkit } from "verovio/esm";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const port = Number(process.env.PORT || 8080);
const verovioModule = await createVerovioModule();

function createToolkit() {
  return new VerovioToolkit(verovioModule);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(payload));
}

function sendText(response, statusCode, text, contentType = "text/plain; charset=utf-8") {
  response.writeHead(statusCode, {
    "Content-Type": contentType,
    "Cache-Control": "no-store"
  });
  response.end(text);
}

async function readRequestBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString("utf8");
}

function buildKernFilename(sourceName) {
  const baseName = sourceName ? sourceName.replace(/\.(musicxml|xml)$/i, "") : "score";
  return `${baseName}.krn`;
}

function buildStaticPath(requestPath) {
  const normalizedPath = requestPath === "/" ? "/index.html" : requestPath;
  const safePath = path.normalize(normalizedPath).replace(/^(\.\.(\/|\\|$))+/, "");
  return path.join(__dirname, safePath);
}

function stripChordMarkers(xmlText) {
  return xmlText.replace(/<chord\s*\/>/g, "");
}

function getReadableErrorMessage(error) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (error && typeof error === "object") {
    const namedMessage = error.message;
    if (typeof namedMessage === "string" && namedMessage.trim()) {
      return namedMessage;
    }

    const name = typeof error.name === "string" && error.name.trim() ? error.name : "";
    const stringified = String(error);
    if (name && stringified !== "[object Object]") {
      return `${name}: ${stringified}`;
    }

    return stringified;
  }

  return String(error || "Unknown server error.");
}

function getErrorDetails(error) {
  if (!error || typeof error !== "object") {
    return {};
  }

  const details = {};
  const propertyNames = Object.getOwnPropertyNames(error);

  for (const propertyName of propertyNames) {
    try {
      const value = error[propertyName];
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || value === null) {
        details[propertyName] = value;
      } else if (value instanceof Error) {
        details[propertyName] = value.message || value.name;
      }
    } catch {
      details[propertyName] = "[unavailable]";
    }
  }

  if (typeof error.stack === "string" && error.stack.trim()) {
    details.stack = error.stack;
  }

  return details;
}

function sendVerovioError(response, error) {
  const message = getReadableErrorMessage(error);
  const webAssemblyException = message.includes("WebAssembly.Exception") || message.includes("[object WebAssembly.Exception]");
  const details = getErrorDetails(error);

  sendJson(response, 500, {
    error: webAssemblyException
      ? "Verovio raised a WebAssembly exception on the server. The file may be unsupported or trigger a Verovio bug."
      : message,
    detail: details.stack || message,
    details
  });
}

function sendStageError(response, stage, error) {
  const message = getReadableErrorMessage(error);
  sendJson(response, 500, {
    error: `Verovio failed during ${stage}.`,
    stage,
    detail: message,
    details: getErrorDetails(error)
  });
}

async function handleConvert(request, response) {
  try {
    const body = await readRequestBody(request);
    const { xmlText, sourceName } = JSON.parse(body);

    if (typeof xmlText !== "string" || !xmlText.trim()) {
      sendJson(response, 400, { error: "Missing MusicXML input." });
      return;
    }

    const toolkit = createToolkit();
    try {
      toolkit.loadData(xmlText);
    } catch (error) {
      sendStageError(response, "MusicXML loadData", error);
      return;
    }

    let kernText;
    try {
      kernText = toolkit.getHumdrum();
    } catch (error) {
      const flattenedXmlText = stripChordMarkers(xmlText);
      if (flattenedXmlText !== xmlText) {
        try {
          const fallbackToolkit = createToolkit();
          fallbackToolkit.loadData(flattenedXmlText);
          kernText = fallbackToolkit.getHumdrum();
          sendJson(response, 200, {
            filename: buildKernFilename(sourceName),
            kernText,
            warning: "Chord markers were flattened to work around a Verovio Humdrum export bug."
          });
          return;
        } catch (fallbackError) {
          sendStageError(response, "Humdrum export", fallbackError);
          return;
        }
      }

      sendStageError(response, "Humdrum export", error);
      return;
    }

    sendJson(response, 200, {
      filename: buildKernFilename(sourceName),
      kernText
    });
  } catch (error) {
    sendVerovioError(response, error);
  }
}

async function handleRenderHumdrum(request, response) {
  try {
    const body = await readRequestBody(request);
    const { humdrumText, scale, pageWidth } = JSON.parse(body);

    if (typeof humdrumText !== "string" || !humdrumText.trim()) {
      sendJson(response, 400, { error: "Missing Humdrum input." });
      return;
    }

    const toolkit = createToolkit();
    toolkit.setOptions({
      adjustPageHeight: true,
      breaks: "auto",
      pageWidth: Math.max(500, Number(pageWidth) || 500),
      scale: Number(scale) || 100
    });
    toolkit.loadData(humdrumText);

    const pageCount = toolkit.getPageCount();
    const svgPages = [];
    for (let page = 1; page <= pageCount; page += 1) {
      svgPages.push(toolkit.renderToSVG(page, {}));
    }

    sendJson(response, 200, { svgPages });
  } catch (error) {
    sendVerovioError(response, error);
  }
}

function createServer() {
  return http.createServer(async (request, response) => {
  try {
    if (request.method === "POST" && request.url === "/convert") {
      await handleConvert(request, response);
      return;
    }

    if (request.method === "POST" && request.url === "/render-humdrum") {
      await handleRenderHumdrum(request, response);
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendText(response, 405, "Method not allowed");
      return;
    }

    const filePath = buildStaticPath(new URL(request.url, `http://${request.headers.host}`).pathname);
    const fileText = await readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    const contentType = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    }[extension] || "application/octet-stream";

    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store"
    });
    response.end(fileText);
  } catch (error) {
    sendText(response, 404, "Not found");
  }
  });
}

function listenOnPort(startPort) {
  const server = createServer();

  server.once("error", (error) => {
    if (error.code === "EADDRINUSE") {
      const nextPort = startPort + 1;
      console.log(`Port ${startPort} is busy, trying ${nextPort}...`);
      listenOnPort(nextPort);
      return;
    }

    throw error;
  });

  server.listen(startPort, () => {
    console.log(`MusicXML Viewer running at http://localhost:${startPort}`);
  });
}

listenOnPort(port);