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

assert.match(html, /const width = requestedWidth;/, "Requested width must remain exact");
assert.doesNotMatch(html, /for \(let candidateWidth = start;/, "Width must not be silently expanded during calibration");
assert.match(html, /gridWidth:\s*calibrationWidth/, "Detected output width must equal the entered width");
assert.doesNotMatch(html, /context\.ellipse\(/, "Generated preview cells must be squares, not ovals");
assert.match(html, /context\.strokeRect\(/, "Generated preview squares must have visible grid borders");
assert.match(html, /filledStrokedRect\(/, "PDF cells must be filled, bordered squares");
assert.match(html, /sampleCropBackgroundColor\(/, "The silhouette mask must use the detected pattern page background");

console.log("Herdan extraction and exact 61×170 sizing regression checks passed.");
