/**
 * Probability engine and mode configuration.
 * Controls how often /pay succeeds, fails, or times out.
 *
 * Mode A — Easy:     mostly success, occasional failure
 * Mode B — Realistic: mix of all outcomes
 * Mode C — Brutal:   frequent timeouts, delayed success
 */

const MODES = {
  A: {
    label: 'Easy',
    success: 0.70,
    failed: 0.20,
    timeout: 0.10,
    // After a timeout, probability the payment eventually succeeds
    timeoutSuccessRate: 0.80,
  },
  B: {
    label: 'Realistic',
    success: 0.45,
    failed: 0.25,
    timeout: 0.30,
    timeoutSuccessRate: 0.60,
  },
  C: {
    label: 'Brutal',
    success: 0.20,
    failed: 0.20,
    timeout: 0.60,
    timeoutSuccessRate: 0.40,
  },
};

let currentMode = 'B';

function getMode() {
  return currentMode;
}

function getModeConfig() {
  return { mode: currentMode, ...MODES[currentMode] };
}

function setMode(mode) {
  if (!MODES[mode]) throw new Error(`Invalid mode: ${mode}. Must be A, B, or C.`);
  currentMode = mode;
}

/**
 * Roll a random outcome for a /pay request.
 * @returns {'success' | 'failed' | 'timeout'}
 */
function rollOutcome() {
  const config = MODES[currentMode];
  const r = Math.random();
  if (r < config.success) return 'success';
  if (r < config.success + config.failed) return 'failed';
  return 'timeout';
}

/**
 * After a timeout, roll whether the payment eventually succeeds.
 * @returns {'success' | 'failed'}
 */
function rollTimeoutResolution() {
  const config = MODES[currentMode];
  return Math.random() < config.timeoutSuccessRate ? 'success' : 'failed';
}

module.exports = { getMode, getModeConfig, setMode, rollOutcome, rollTimeoutResolution, MODES };
