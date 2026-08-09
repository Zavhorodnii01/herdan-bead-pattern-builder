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
   ${extractFunction("isDetectedCellActive")};
   ${extractFunction("fitDetectedShapeToGrid")};
   ${extractFunction("sharpenDetectedTerminalTips")};
   ${extractFunction("findOutsideBackground")};
   this.findCentralPendantAnchor = findCentralPendantAnchor;
   this.calculateDetectedGrid = calculateDetectedGrid;
   this.padTerminalCrop = padTerminalCrop;
   this.isDetectedCellActive = isDetectedCellActive;
   this.fitDetectedShapeToGrid = fitDetectedShapeToGrid;
   this.sharpenDetectedTerminalTips = sharpenDetectedTerminalTips;
   this.findOutsideBackground = findOutsideBackground;`,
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
  totalHeight: 170,
  cropWidth: 75,
  cropHeight: 215,
  pendantSpan: 61,
  cellAspectRatio: 1,
});
assert.deepEqual(
  JSON.parse(JSON.stringify(detectedGrid)),
  {
    gridWidth: 61,
    gridHeight: 170,
    totalHeight: 170,
    naturalGridHeight: 215,
    pixelsPerRow: 1,
  },
  "The entered height must be the exact total height, regardless of the source image's natural height",
);

const arbitraryHeightGrid = geometrySandbox.calculateDetectedGrid({
  calibrationWidth: 61,
  totalHeight: 193,
  cropWidth: 61,
  cropHeight: 170,
  pendantSpan: 61,
  cellAspectRatio: 1,
});
assert.equal(arbitraryHeightGrid.gridHeight, 193, "The program must accept any requested complete height, not assume 169 or 170");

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

assert.equal(geometrySandbox.isDetectedCellActive(5, 100), false, "A tiny edge overlap must not widen a pointed tip");
assert.equal(geometrySandbox.isDetectedCellActive(20, 100), true, "A real bead cell must remain active");

const shapeWidth = 5;
const shapeHeight = 10;
const insetShape = new Uint8Array(shapeWidth * shapeHeight);
insetShape[2 * shapeWidth + 2] = 1;
insetShape[7 * shapeWidth + 2] = 1;
const fittedShape = geometrySandbox.fitDetectedShapeToGrid(insetShape, shapeWidth, shapeHeight);
assert.equal(fittedShape[2], 1, "The upper terminal bead must reach the first requested row");
assert.equal(fittedShape[(shapeHeight - 1) * shapeWidth + 2], 1, "The lower terminal bead must reach the final requested row");

const terminalWidth = 21;
const terminalHeight = 14;
const bluntTerminals = new Uint8Array(terminalWidth * terminalHeight);
for (let y = 0; y < 8; y += 1) {
  for (let x = 2; x <= 8; x += 1) bluntTerminals[y * terminalWidth + x] = 1;
  for (let x = 12; x <= 18; x += 1) bluntTerminals[y * terminalWidth + x] = 1;
}
for (let y = 8; y < terminalHeight; y += 1) {
  for (let x = 7; x <= 13; x += 1) bluntTerminals[y * terminalWidth + x] = 1;
}
const sharpTerminals = geometrySandbox.sharpenDetectedTerminalTips(bluntTerminals, terminalWidth, terminalHeight);
const activeXs = (row) => Array.from({ length: terminalWidth }, (_, x) => x)
  .filter((x) => sharpTerminals[row * terminalWidth + x]);
assert.deepEqual(activeXs(0), [5, 15], "Each upper strap must begin with exactly one bead");
assert.deepEqual(activeXs(1), [4, 5, 6, 14, 15, 16], "Upper tips must widen as a bead-by-bead staircase");
assert.deepEqual(activeXs(terminalHeight - 1), [10], "The lower ending must finish with exactly one central bead");

// The centre is connected to every corner only diagonally. Four-direction
// flood fill incorrectly calls it an enclosed hole and turns it into a white
// bead; eight-direction background connectivity must keep it outside.
const diagonalRing = new Uint8Array([
  0, 1, 0,
  1, 0, 1,
  0, 1, 0,
]);
const diagonalOutside = geometrySandbox.findOutsideBackground(diagonalRing, 3, 3);
assert.equal(diagonalOutside[4], 1, "Diagonal exterior gaps must remain background, not white halo beads");

assert.doesNotMatch(html, /fringeLengthInput/, "There must not be a second height field that silently adds rows");
assert.match(html, /heightInput[^]*value="245"/, "The verified complete height for this herdan must default to 245");
assert.match(html, /Ширина схеми \(точна кількість бісеринок\)/, "The UI must state that width is exact");
assert.match(html, /widthInput[^]*value="61"/, "The verified width must remain 61");
assert.match(html, /Висота всієї схеми/, "The UI must state that height covers the complete scheme");
assert.doesNotMatch(html, /for \(let candidateWidth = start;/, "Width must not be silently expanded during calibration");
assert.match(html, /context\.ellipse\(/, "Generated preview cells must look like oval beads");
assert.doesNotMatch(extractFunction("drawGrid"), /ellipsePath\(/, "PDF cells must stay square, not oval");
assert.match(html, /filledStrokedRect\(/, "PDF cells must be filled, bordered squares");
assert.match(html, /sampleCropBackgroundColor\(/, "The silhouette mask must use the detected pattern page background");
assert.match(extractFunction("detectTwinStripGeometry"), /padTerminalCrop\(/, "Detected top and bottom beads must receive terminal crop padding");
assert.match(extractFunction("drawPattern"), /bottomPadding = 4/, "The preview must not add a large white strip below the last row");

console.log("Herdan extraction, exact total height, and sharp terminal-edge regression checks passed.");
