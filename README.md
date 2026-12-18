# Arcane Summon Oracle — Gacha Expected Value & Luck Calculator

An RPG-styled web application for calculating exact gacha pull probabilities, expected values, and summon luck percentiles across multiple games and banner systems.

https://nathan00yiu.github.io/Expected_value_calculator/

## Features

- **Exact Probability & Expected Value Engine**:
  - Calculates the exact chance (`%` up to 6 decimal places) of obtaining your target character(s) within your available pulls.
  - Shows **Expected Target Copies (EV)**, **Expected Pulls Needed**, confidence milestones (**50% / 80% / 95% / Worst Case**), and an interactive **Cumulative Probability Curve**.
- **Built-in Game Presets**:
  - **Custom / Flat Rate** (default `1%`, editable per target)
  - **Genshin Impact** (`0.6%` base, soft pity at `74` with `+6%/pull`, hard pity `90`, 50/50 + Guarantee + **Capturing Radiance**)
  - **Honkai: Star Rail / ZZZ** (`0.6%` base, soft pity `74`, hard pity `90`, 50/50 + Guarantee)
  - **Wuthering Waves** (`0.8%` base, soft pity `66`, hard pity `80`, 50/50 + Guarantee)
  - **Arknights** (`2.0%` base, soft pity `51` with `+2%/pull`, hard pity `99`, 50% rate-up)
  - **Spark-Only Gacha** (e.g., Blue Archive / Uma Musume with 200-pull spark)
  - **Monster Strike (Multi-Target Shared Pool)** (`1.2%` per featured 6★, no pity)
- **Multi-Target Roster & Pool Rules**:
  - Add or remove multiple target characters and set copies needed.
  - Choose between **Sequential Banners**, **Shared Pool (At least 1 of ANY)**, **Shared Pool (Collect ALL distinct)**, or **Shared Pool (Get N total hits)**.
- **Luck Calculator & Saved Luck Records**:
  - Switch to the **🍀 Luck Calculator** tab, enter **Pulls Used** and **Targets Obtained**, and see your Luck Rank (*Mythic* to *Cursed*), percentile, and exact odds.
  - Save, load, and delete your **Luck Records** in `localStorage`.
- **Saveable Templates**:
  - Save your favorite game/banner/target setups as named templates in `localStorage` and reload them anytime from **📜 Saved Templates**.

## Usage

Open `index.html` directly in any modern web browser (no build step or server required).

## Files

- `index.html` — Application layout and controls
- `styles.css` — Dark fantasy RPG theme and responsive styling
- `app.js` — Exact PMF/DP probability math, chart renderer, Luck Calculator, and `localStorage` persistence
- `bg-rpg.jpg` — Arcane starry library background image
