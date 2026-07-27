import { memo, useState } from "react";
import type { AdvancedRenderSettings } from "../types";

interface AdvancedRenderPanelProps {
  value: AdvancedRenderSettings;
  onChange: (value: AdvancedRenderSettings) => void;
  onReset: () => void;
  onRecalibrate: () => void;
  canRecalibrate: boolean;
}

export const AdvancedRenderPanel = memo(function AdvancedRenderPanel({
  value,
  onChange,
  onReset,
  onRecalibrate,
  canRecalibrate,
}: AdvancedRenderPanelProps) {
  const [open, setOpen] = useState(false);
  const patch = (next: Partial<AdvancedRenderSettings>) =>
    onChange({ ...value, ...next });

  return (
    <div className="advanced-render">
      <button
        type="button"
        className={`advanced-render__trigger${open ? " is-active" : ""}`}
        aria-expanded={open}
        aria-controls="advanced-render-panel"
        onClick={() => setOpen((current) => !current)}
      >
        <span>⚙</span>
        SETTINGS
      </button>
      {open ? (
        <section
          id="advanced-render-panel"
          className="advanced-render__panel"
          aria-label="Advanced render settings"
        >
          <header>
            <div>
              <small>RENDER PIPELINE</small>
              <strong>ADVANCED CONTROL</strong>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close settings">
              ×
            </button>
          </header>

          <label className="advanced-render__range">
            <span>
              MAX DPR <strong>{value.dprCap.toFixed(2)}</strong>
            </span>
            <input
              type="range"
              min="0.35"
              max="1"
              step="0.05"
              value={value.dprCap}
              onChange={(event) =>
                patch({ dprCap: Number(event.target.value) })
              }
            />
          </label>

          <div className="advanced-render__selects">
            <label>
              <span>SHADOWS</span>
              <select
                value={value.shadows}
                onChange={(event) =>
                  patch({
                    shadows: event.target
                      .value as AdvancedRenderSettings["shadows"],
                  })
                }
              >
                <option value="auto">Automatic</option>
                <option value="on">Always</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label>
              <span>MATERIALS</span>
              <select
                value={value.materials}
                onChange={(event) =>
                  patch({
                    materials: event.target
                      .value as AdvancedRenderSettings["materials"],
                  })
                }
              >
                <option value="auto">Automatic</option>
                <option value="high">Original</option>
                <option value="medium">Lambert far</option>
                <option value="low">Low</option>
                <option value="extreme">Basic</option>
              </select>
            </label>
            <label>
              <span>STADIUM</span>
              <select
                value={value.stadium}
                onChange={(event) =>
                  patch({
                    stadium: event.target
                      .value as AdvancedRenderSettings["stadium"],
                  })
                }
              >
                <option value="auto">Automatic</option>
                <option value="full">Full</option>
                <option value="reduced">Reduced</option>
                <option value="minimal">Minimal</option>
              </select>
            </label>
          </div>

          <div className="advanced-render__switches">
            <label>
              <input
                type="checkbox"
                checked={value.nameTags}
                onChange={(event) => patch({ nameTags: event.target.checked })}
              />
              <span>NAMETAGS</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={value.boostTrails}
                onChange={(event) =>
                  patch({ boostTrails: event.target.checked })
                }
              />
              <span>BOOST TRAILS</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={value.highFrameRate}
                onChange={(event) =>
                  patch({ highFrameRate: event.target.checked })
                }
              />
              <span>HIGH FPS (60)</span>
            </label>
          </div>
          <p className="advanced-render__hint">
            HIGH FPS only kicks in on Auto/Max quality when the device has
            headroom to spare; if performance drops it falls back to 30 on
            its own.
          </p>

          <footer>
            <span>Changes are saved locally</span>
            <div>
              <button
                onClick={onRecalibrate}
                disabled={!canRecalibrate}
                title="Re-measure this device's performance"
              >
                RECALIBRATE GPU
              </button>
              <button onClick={onReset}>RESET</button>
            </div>
          </footer>
        </section>
      ) : null}
    </div>
  );
});
