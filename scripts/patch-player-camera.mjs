import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const packageRoot = join(process.cwd(), "node_modules", "@rlrml", "player");
const packageJsonPath = join(packageRoot, "package.json");
const bundlePath = join(packageRoot, "dist", "index.js");
const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8"));

if (packageJson.version !== "1.2.0") {
  throw new Error(
    `Unsupported @rlrml/player ${packageJson.version}; review the free-camera patch.`,
  );
}

let source = await readFile(bundlePath, "utf8");

const replacements = [
  [
    `i.button === 2 && this.mode === "free" && !this.isFollowingViewer && (this.isRightMouseDown = !0, this.domElement.requestPointerLock?.());`,
    `i.button === 0 && this.mode === "free" && !this.isFollowingViewer && (this.isRightMouseDown = !0, i.preventDefault(), this.domElement.requestPointerLock?.());`,
  ],
  [
    `i.button === 2 && (this.isRightMouseDown = !1, document.pointerLockElement === this.domElement && document.exitPointerLock?.());`,
    `i.button === 0 && (this.isRightMouseDown = !1, document.pointerLockElement === this.domElement && document.exitPointerLock?.());`,
  ],
  [
    `case "KeyW":
        case "ArrowUp":
          this.freeCamKeys.forward = !0;
          break;
        case "KeyS":
        case "ArrowDown":
          this.freeCamKeys.backward = !0;
          break;
        case "KeyA":
        case "ArrowLeft":
          this.freeCamKeys.left = !0;
          break;
        case "KeyD":
        case "ArrowRight":
          this.freeCamKeys.right = !0;
          break;
        case "Space":
          this.freeCamKeys.up = !0;
          break;
        case "ShiftLeft":
        case "ShiftRight":
          this.freeCamKeys.down = !0;
          break;`,
    `case "KeyW":
          this.freeCamKeys.forward = !0;
          break;
        case "KeyS":
          this.freeCamKeys.backward = !0;
          break;
        case "KeyA":
          this.freeCamKeys.left = !0;
          break;
        case "KeyD":
          this.freeCamKeys.right = !0;
          break;
        case "ControlLeft":
        case "ControlRight":
          this.freeCamKeys.up = !0;
          e.preventDefault();
          break;
        case "ShiftLeft":
        case "ShiftRight":
          this.freeCamKeys.down = !0;
          e.preventDefault();
          break;`,
  ],
  [
    `case "KeyW":
      case "ArrowUp":
        this.freeCamKeys.forward = !1;
        break;
      case "KeyS":
      case "ArrowDown":
        this.freeCamKeys.backward = !1;
        break;
      case "KeyA":
      case "ArrowLeft":
        this.freeCamKeys.left = !1;
        break;
      case "KeyD":
      case "ArrowRight":
        this.freeCamKeys.right = !1;
        break;
      case "Space":
        this.freeCamKeys.up = !1;
        break;
      case "ShiftLeft":
      case "ShiftRight":
        this.freeCamKeys.down = !1;
        break;`,
    `case "KeyW":
        this.freeCamKeys.forward = !1;
        break;
      case "KeyS":
        this.freeCamKeys.backward = !1;
        break;
      case "KeyA":
        this.freeCamKeys.left = !1;
        break;
      case "KeyD":
        this.freeCamKeys.right = !1;
        break;
      case "ControlLeft":
      case "ControlRight":
        this.freeCamKeys.up = !1;
        break;
      case "ShiftLeft":
      case "ShiftRight":
        this.freeCamKeys.down = !1;
        break;`,
  ],
];

let changed = false;
for (const [original, replacement] of replacements) {
  if (source.includes(replacement)) continue;
  if (!source.includes(original)) {
    throw new Error("The @rlrml/player camera bundle no longer matches the patch.");
  }
  source = source.replace(original, replacement);
  changed = true;
}

if (changed) await writeFile(bundlePath, source);
