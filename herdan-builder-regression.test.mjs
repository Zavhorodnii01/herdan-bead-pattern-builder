import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const htmlPath = new URL("./index.html", import.meta.url);
const html = fs.readFileSync(htmlPath, "utf8");

function extractFunction(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing ${name}()`);
  const bodyStart = html.indexOf("{", start);
  let depth = 0;
  for (let index = bodyStart; index < html.length; index += 1) {
    if (html[index] === "{") depth += 1;
    if (html[index] === "}") depth -= 1;
    if (depth === 0) return html.slice(start, index + 1);
  }
  throw new Error(`Unclosed ${name}()`);
}

const sandbox = {};
vm.runInNewContext(`${extractFunction("findPrimaryHerdanBounds")}; this.findPrimaryHerdanBounds = findPrimaryHerdanBounds;`, sandbox);

const geometrySandbox = {};
vm.runInNewContext(
  `${extractFunction("median")};
   ${extractFunction("rowRuns")};
   ${extractFunction("findCentralPendantAnchor")};
   ${extractFunction("clampInteger")};
   ${extractFunction("calculateDetectedGrid")};
   ${extractFunction("padTerminalCrop")};
   ${extractFunction("stretchDetectedFringeToLastRow")};
   this.findCentralPendantAnchor = findCentralPendantAnchor;
   this.calculateDetectedGrid = calculateDetectedGrid;
   this.padTerminalCrop = padTerminalCrop;
   this.stretchDetectedFringeToLastRow = stretchDetectedFringeToLastRow;`,
  geometrySandbox,
);

const width = 120;
const height = 180;
const mask = new Uint8Array(width * height);
const fill = (left, top, right, bottom) => {
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) mask[y * width + x] = 1;
  }
};

// The herdan is the tall, centered component. A page heading and two lower
// printed charts are deliberately larger distractions.
fill(47, 15, 72, 142);
fill(5, 4, 92, 13);
fill(2, 150, 51, 178);
fill(68, 150, 117, 178);

const bounds = sandbox.findPrimaryHerdanBounds(mask, width, height);
assert.deepEqual(
  JSON.parse(JSON.stringify(bounds)),
  { left: 47, top: 15, right: 72, bottom: 142 },
  "The complete centered herdan must win over page decorations and lower chart pages",
);

// Width 61 belongs to the stable central pendant, not to the two upper strips
// and their gap. Detached side decorations must not enlarge that calibration.
const pendantMask = new Uint8Array(width * height);
const fillPendant = (left, top, right, bottom) => {
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) pendantMask[y * width + x] = 1;
  }
};
fillPendant(25, 10, 44, 69);
fillPendant(75, 10, 94, 69);
fillPendant(30, 70, 90, 129); // exactly 61 cells wide
fillPendant(5, 90, 14, 109); // side decoration
fillPendant(106, 90, 115, 109); // side decoration
for (let y = 130; y <= 150; y += 1) {
  const inset = y - 129;
  fillPendant(30 + inset, y, 90 - inset, y);
}

const pendantAnchor = geometrySandbox.findCentralPendantAnchor(
  pendantMask,
  width,
  { left: 0, top: 0, right: width - 1, bottom: height - 1 },
);
assert.equal(pendantAnchor.span, 61, "The central pendant must define width 61");
assert.ok(pendantAnchor.y >= 70 && pendantAnchor.y <= 129, "The calibration row must be inside the central pendant");

const detectedGrid = geometrySandbox.calculateDetectedGrid({
  calibrationWidth: 61,
  bodyHeight: 170,
  fringeLength: 45,
  cropWidth: 75,
  cropHeight: 215,
  pendantSpan: 61,
  cellAspectRatio: 1,
});
assert.deepEqual(
  JSON.parse(JSON.stringify(detectedGrid)),
  {
    gridWidth: 75,
    gridHeight: 215,
    bodyHeight: 170,
    fringeRows: 45,
    naturalGridHeight: 215,
    pixelsPerRow: 1,
  },
  "The 170-row body and 45-bead fringe must remain separate",
);

const bodyOnlyGrid = geometrySandbox.calculateDetectedGrid({
  calibrationWidth: 61,
  bodyHeight: 170,
  fringeLength: 0,
  cropWidth: 61,
  cropHeight: 170,
  pendantSpan: 61,
  cellAspectRatio: 1,
});
assert.equal(bodyOnlyGrid.gridHeight, 170, "Setting the fringe to zero must keep an exact 170-row body");
assert.equal(bodyOnlyGrid.fringeRows, 0, "No fringe rows may be added when the field is zero");

const paddedTerminalCrop = geometrySandbox.padTerminalCrop(
  { left: 20, top: 10, right: 80, bottom: 90 },
  100,
  6,
);
assert.deepEqual(
  JSON.parse(JSON.stringify(paddedTerminalCrop)),
  { left: 20, top: 6, right: 80, bottom: 94 },
  "The source crop must preserve a complete half-bead around both terminal rows without changing width",
);

// Thin, detached final beads can be missed by the area threshold even though
// the user requested a 45-row fringe. Keep the woven body unchanged and fit
// only the detected fringe to the final requested row.
const fringeWidth = 5;
const fringeHeight = 10;
const fringeBodyHeight = 6;
const shortFringe = new Uint8Array(fringeWidth * fringeHeight);
shortFringe[5 * fringeWidth + 2] = 1; // final body row
shortFringe[6 * fringeWidth + 1] = 1;
shortFringe[6 * fringeWidth + 2] = 1;
shortFringe[6 * fringeWidth + 3] = 1;
shortFringe[7 * fringeWidth + 2] = 1; // detected tip stops two rows early
const fittedFringe = geometrySandbox.stretchDetectedFringeToLastRow(
  shortFringe,
  fringeWidth,
  fringeHeight,
  fringeBodyHeight,
);
assert.equal(fittedFringe[9 * fringeWidth + 2], 1, "The longest fringe strand must reach the final grid row");
assert.deepEqual(
  Array.from(fittedFringe.slice(0, fringeBodyHeight * fringeWidth)),
  Array.from(shortFringe.slice(0, fringeBodyHeight * fringeWidth)),
  "Fitting the fringe must not stretch or lower the 170-row woven body",
);

assert.match(html, /fringeLengthInput[^]*value="45"/, "The verified 45-bead fringe must be the default");
assert.match(html, /Максимальна ширина центрального кулона/, "The UI must explain where width 61 is measured");
assert.match(html, /Довжина тканої основи/, "The UI must separate the body height from the fringe");
assert.doesNotMatch(html, /for \(let candidateWidth = start;/, "Width must not be silently expanded during calibration");
assert.match(html, /context\.ellipse\(/, "Generated preview cells must look like oval beads");
assert.doesNotMatch(extractFunction("drawGrid"), /ellipsePath\(/, "PDF cells must stay square, not oval");
assert.match(html, /filledStrokedRect\(/, "PDF cells must be filled, bordered squares");
assert.match(html, /sampleCropBackgroundColor\(/, "The silhouette mask must use the detected pattern page background");
assert.match(extractFunction("detectTwinStripGeometry"), /padTerminalCrop\(/, "Detected top and bottom beads must receive terminal crop padding");
assert.match(extractFunction("drawPattern"), /bottomPadding = 4/, "The preview must not add a large white strip below the last row");

console.log("Herdan extraction and central 61 × body 170 + fringe 45 regression checks passed.");
