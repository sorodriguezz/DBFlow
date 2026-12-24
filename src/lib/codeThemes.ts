/** The app's two grounds, white and black, and the schemes its code is coloured with.
 *
 * A scheme is picked per mode, because one made for a dark ground is unreadable on a light one. It
 * colours code and nothing else: every surface stays white or black whatever the scheme, and the
 * one colour the interface has is the accent the user picks (`lib/accent.ts`).
 */

export interface Ground {
  surface: string;
  surfaceRaised: string;
  border: string;
  text: string;
  textMuted: string;
}

export const GROUND: Record<"light" | "dark", Ground> = {
  light: { surface: "#ffffff", surfaceRaised: "#ffffff", border: "#e4e4e4", text: "#0a0a0a", textMuted: "#5c5c5c" },
  dark: { surface: "#000000", surfaceRaised: "#0a0a0a", border: "#303030", text: "#f5f5f5", textMuted: "#a3a3a3" },
};

export interface CodeThemeTokens {
  comment: string;
  keyword: string;
  string: string;
  number: string;
  fn: string;
  type: string;
  variable: string;
  constant: string;
  operator: string;
  tag: string;
  attribute: string;
}

export interface CodeTheme {
  id: string;
  name: string;
  mode: "light" | "dark";
  tokens: CodeThemeTokens;
}

export const DARK_THEMES: CodeTheme[] = [
  {
    id: "dbflow-dark",
    name: "DBFlow Dark",
    mode: "dark",
    tokens: {
      comment: "#8a8a8a",
      keyword: "#82b1ff",
      string: "#a6dd74",
      number: "#f5c542",
      fn: "#5fd6d0",
      type: "#5fd6d0",
      variable: "#f5f5f5",
      constant: "#f5c542",
      operator: "#ffa98a",
      tag: "#ff8259",
      attribute: "#f5c542",
    },
  },
  {
    id: "dracula",
    name: "Dracula",
    mode: "dark",
    tokens: {
      comment: "#6272a4",
      keyword: "#ff79c6",
      string: "#f1fa8c",
      number: "#bd93f9",
      fn: "#50fa7b",
      type: "#8be9fd",
      variable: "#f8f8f2",
      constant: "#bd93f9",
      operator: "#ff79c6",
      tag: "#ff79c6",
      attribute: "#50fa7b",
    },
  },
  {
    id: "monokai",
    name: "Monokai",
    mode: "dark",
    tokens: {
      comment: "#75715e",
      keyword: "#f92672",
      string: "#e6db74",
      number: "#ae81ff",
      fn: "#a6e22e",
      type: "#66d9ef",
      variable: "#f8f8f2",
      constant: "#ae81ff",
      operator: "#f92672",
      tag: "#f92672",
      attribute: "#a6e22e",
    },
  },
  {
    id: "one-dark",
    name: "One Dark",
    mode: "dark",
    tokens: {
      comment: "#5c6370",
      keyword: "#c678dd",
      string: "#98c379",
      number: "#d19a66",
      fn: "#61afef",
      type: "#e5c07b",
      variable: "#e06c75",
      constant: "#d19a66",
      operator: "#56b6c2",
      tag: "#e06c75",
      attribute: "#d19a66",
    },
  },
  {
    id: "darcula",
    name: "Darcula (JetBrains)",
    mode: "dark",
    tokens: {
      comment: "#808080",
      keyword: "#cc7832",
      string: "#6a8759",
      number: "#6897bb",
      fn: "#ffc66d",
      type: "#a9b7c6",
      variable: "#9876aa",
      constant: "#9876aa",
      operator: "#a9b7c6",
      tag: "#e8bf6a",
      attribute: "#bababa",
    },
  },
  {
    id: "nord",
    name: "Nord",
    mode: "dark",
    tokens: {
      comment: "#616e88",
      keyword: "#81a1c1",
      string: "#a3be8c",
      number: "#b48ead",
      fn: "#88c0d0",
      type: "#8fbcbb",
      variable: "#d8dee9",
      constant: "#b48ead",
      operator: "#81a1c1",
      tag: "#81a1c1",
      attribute: "#8fbcbb",
    },
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    mode: "dark",
    tokens: {
      comment: "#565f89",
      keyword: "#bb9af7",
      string: "#9ece6a",
      number: "#ff9e64",
      fn: "#7aa2f7",
      type: "#2ac3de",
      variable: "#c0caf5",
      constant: "#ff9e64",
      operator: "#89ddff",
      tag: "#f7768e",
      attribute: "#bb9af7",
    },
  },
  {
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    mode: "dark",
    tokens: {
      comment: "#928374",
      keyword: "#fb4934",
      string: "#b8bb26",
      number: "#d3869b",
      fn: "#b8bb26",
      type: "#fabd2f",
      variable: "#ebdbb2",
      constant: "#d3869b",
      operator: "#8ec07c",
      tag: "#8ec07c",
      attribute: "#fabd2f",
    },
  },
  {
    id: "github-dark",
    name: "GitHub Dark",
    mode: "dark",
    tokens: {
      comment: "#8b949e",
      keyword: "#ff7b72",
      string: "#a5d6ff",
      number: "#79c0ff",
      fn: "#d2a8ff",
      type: "#ffa657",
      variable: "#c9d1d9",
      constant: "#79c0ff",
      operator: "#ff7b72",
      tag: "#7ee787",
      attribute: "#79c0ff",
    },
  },
  {
    id: "night-owl",
    name: "Night Owl",
    mode: "dark",
    tokens: {
      comment: "#637777",
      keyword: "#c792ea",
      string: "#ecc48d",
      number: "#f78c6c",
      fn: "#82aaff",
      type: "#ffcb8b",
      variable: "#d6deeb",
      constant: "#f78c6c",
      operator: "#c792ea",
      tag: "#caece6",
      attribute: "#c5e478",
    },
  },
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    mode: "dark",
    tokens: {
      comment: "#6c7086",
      keyword: "#cba6f7",
      string: "#a6e3a1",
      number: "#fab387",
      fn: "#89b4fa",
      type: "#f9e2af",
      variable: "#cdd6f4",
      constant: "#fab387",
      operator: "#89dceb",
      tag: "#f38ba8",
      attribute: "#f9e2af",
    },
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    mode: "dark",
    // Solarized Light's sixteen colours with the base tones swapped for their dark twins — that
    // symmetry is the scheme — so the accents below are the light entry's, role for role, and only
    // the comment tone moves (base01 here, base1 there).
    tokens: {
      comment: "#586e75",
      keyword: "#859900",
      string: "#2aa198",
      number: "#d33682",
      fn: "#268bd2",
      type: "#b58900",
      variable: "#268bd2",
      constant: "#cb4b16",
      operator: "#859900",
      tag: "#268bd2",
      attribute: "#b58900",
    },
  },
  {
    id: "omni-owl",
    name: "Omni Owl",
    mode: "dark",
    // One violet-black for the editor, the side bar and the panel alike; the tab strip and status bar
    // are the only step, and the line highlight the only lift.
    tokens: {
      comment: "#746699",
      keyword: "#ff79c6",
      string: "#e7de79",
      number: "#78d1e1",
      fn: "#67e480",
      type: "#988bc7",
      variable: "#e1e1e6",
      constant: "#78d1e1",
      operator: "#ff79c6",
      tag: "#ff79c6",
      attribute: "#67e480",
    },
  },
  {
    id: "panda-syntax",
    name: "Panda Syntax",
    mode: "dark",
    tokens: {
      comment: "#676b79",
      keyword: "#ff75b5",
      string: "#19f9d8",
      number: "#ffb86c",
      fn: "#6fc1ff",
      type: "#19f9d8",
      variable: "#e6e6e6",
      constant: "#ffb86c",
      operator: "#e6e6e6",
      tag: "#ff2c6d",
      attribute: "#ffb86c",
    },
  },
  {
    id: "pink-cat-boo",
    name: "Pink Cat Boo",
    mode: "dark",
    tokens: {
      comment: "#6d7a72",
      keyword: "#ff4791",
      string: "#fae8b6",
      number: "#ff38a2",
      fn: "#ffc85b",
      // `support.type`: the theme names no colour for a declared type.
      type: "#94afe8",
      variable: "#eba4ac",
      constant: "#58b896",
      operator: "#ff4791",
      tag: "#fa508c",
      attribute: "#e6a1ff",
    },
  },
  {
    id: "black",
    name: "Black",
    mode: "dark",
    // Black everywhere, as the theme is: the editor, the side bar, the panel, the menus.
    tokens: {
      comment: "#729098",
      keyword: "#e9ca5c",
      string: "#cee397",
      number: "#b5cea8",
      fn: "#e9aeba",
      type: "#b5b5ad",
      variable: "#63b0c6",
      constant: "#e9ca5c",
      operator: "#d4d4d4",
      tag: "#e9ca5c",
      attribute: "#63b0c6",
    },
  },
  {
    id: "midnight-synth",
    name: "Midnight Synth",
    mode: "dark",
    // Several of the theme's colours carry an alpha, which these values can't (see the test); each is
    // the colour it paints, laid onto the editor as VS Code lays it.
    tokens: {
      comment: "#856fa3",
      keyword: "#ff57f7",
      string: "#d2c1bf",
      number: "#ff607b",
      fn: "#57dae4",
      type: "#fe4450",
      variable: "#c368ff",
      constant: "#ff7164",
      operator: "#efeef0",
      tag: "#b78aff",
      attribute: "#77b7ff",
    },
  },
  {
    id: "vercel",
    name: "Vercel",
    mode: "dark",
    tokens: {
      comment: "#888888",
      keyword: "#f75f8f",
      string: "#62c073",
      number: "#ffffff",
      fn: "#bf7af0",
      type: "#ffffff",
      variable: "#dce3ea",
      constant: "#43aaf9",
      operator: "#43aaf9",
      tag: "#62c073",
      attribute: "#bf7af0",
    },
  },
];

export const LIGHT_THEMES: CodeTheme[] = [
  {
    id: "dbflow-light",
    name: "DBFlow Light",
    mode: "light",
    tokens: {
      comment: "#707070",
      keyword: "#0b4fd0",
      string: "#2f7a12",
      number: "#8f5a00",
      fn: "#0a7079",
      type: "#0a7079",
      variable: "#0a0a0a",
      constant: "#8f6400",
      operator: "#b0431c",
      tag: "#c2330a",
      attribute: "#8f6400",
    },
  },
  {
    id: "github-light",
    name: "GitHub Light",
    mode: "light",
    tokens: {
      comment: "#6e7781",
      keyword: "#cf222e",
      string: "#0a3069",
      number: "#0550ae",
      fn: "#8250df",
      type: "#953800",
      variable: "#24292f",
      constant: "#0550ae",
      operator: "#cf222e",
      tag: "#116329",
      attribute: "#0550ae",
    },
  },
  {
    id: "one-light",
    name: "One Light",
    mode: "light",
    tokens: {
      comment: "#a0a1a7",
      keyword: "#a626a4",
      string: "#50a14f",
      number: "#986801",
      fn: "#4078f2",
      type: "#c18401",
      variable: "#e45649",
      constant: "#986801",
      operator: "#0184bc",
      tag: "#e45649",
      attribute: "#986801",
    },
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    mode: "light",
    tokens: {
      comment: "#93a1a1",
      keyword: "#859900",
      string: "#2aa198",
      number: "#d33682",
      fn: "#268bd2",
      type: "#b58900",
      variable: "#268bd2",
      constant: "#cb4b16",
      operator: "#859900",
      tag: "#268bd2",
      attribute: "#b58900",
    },
  },
  {
    id: "gruvbox-light",
    name: "Gruvbox Light",
    mode: "light",
    tokens: {
      comment: "#928374",
      keyword: "#9d0006",
      string: "#79740e",
      number: "#8f3f71",
      fn: "#79740e",
      type: "#b57614",
      variable: "#3c3836",
      constant: "#8f3f71",
      operator: "#427b58",
      tag: "#427b58",
      attribute: "#b57614",
    },
  },
  {
    id: "catppuccin-latte",
    name: "Catppuccin Latte",
    mode: "light",
    tokens: {
      comment: "#9ca0b0",
      keyword: "#8839ef",
      string: "#40a02b",
      number: "#fe640b",
      fn: "#1e66f5",
      type: "#df8e1d",
      variable: "#4c4f69",
      constant: "#fe640b",
      operator: "#04a5e5",
      tag: "#d20f39",
      attribute: "#df8e1d",
    },
  },
  {
    id: "quiet-light",
    name: "Quiet Light",
    mode: "light",
    tokens: {
      comment: "#aaaaaa",
      keyword: "#4b83cd",
      string: "#448c27",
      number: "#ab6526",
      fn: "#aa3731",
      type: "#7a3e9d",
      variable: "#333333",
      constant: "#ab6526",
      operator: "#777777",
      tag: "#91b3e0",
      attribute: "#8f9d6a",
    },
  },
  {
    id: "xcode-light",
    name: "Xcode Light",
    mode: "light",
    tokens: {
      comment: "#5d6c79",
      keyword: "#ad3da4",
      string: "#d12f1b",
      number: "#272ad8",
      fn: "#4b21b0",
      type: "#3900a0",
      variable: "#262626",
      constant: "#272ad8",
      operator: "#262626",
      tag: "#ad3da4",
      attribute: "#805ea7",
    },
  },
  {
    id: "tokyo-night-light",
    name: "Tokyo Night Light",
    mode: "light",
    tokens: {
      comment: "#9699a3",
      keyword: "#5a4a78",
      string: "#385f0d",
      number: "#965027",
      fn: "#34548a",
      type: "#166775",
      variable: "#343b58",
      constant: "#965027",
      operator: "#006c86",
      tag: "#8c4351",
      attribute: "#5a4a78",
    },
  },
  {
    id: "ayu-light",
    name: "Ayu Light",
    mode: "light",
    tokens: {
      comment: "#abb0b6",
      keyword: "#fa8d3e",
      string: "#86b300",
      number: "#a37acc",
      fn: "#f2ae49",
      type: "#399ee6",
      variable: "#5c6166",
      constant: "#a37acc",
      operator: "#ed9366",
      tag: "#55b4d4",
      attribute: "#f2ae49",
    },
  },
  {
    id: "night-owl-light",
    name: "Night Owl Light",
    mode: "light",
    tokens: {
      comment: "#989fb1",
      keyword: "#994cc3",
      // The quoted-string colour, which is nearly every string in a file; the scheme gives only bare
      // `string` scopes (template literals) its function blue.
      string: "#c96765",
      number: "#aa0982",
      fn: "#4876d6",
      type: "#111111",
      variable: "#403f53",
      constant: "#aa0982",
      operator: "#994cc3",
      tag: "#994cc3",
      attribute: "#4876d6",
    },
  },
  {
    id: "rose-pine-dawn",
    name: "Rosé Pine Dawn",
    mode: "light",
    // Rosé Pine's own layering: `base` for the frame, and the lighter `surface` for the panels, menus
    // and widgets that sit on it.
    tokens: {
      comment: "#9893a5",
      keyword: "#286983",
      string: "#ea9d34",
      number: "#d7827e",
      fn: "#d7827e",
      type: "#56949f",
      variable: "#575279",
      constant: "#d7827e",
      operator: "#286983",
      tag: "#56949f",
      attribute: "#907aa9",
    },
  },
  {
    id: "noctis-hibernus",
    name: "Noctis Hibernus",
    mode: "light",
    tokens: {
      comment: "#8ca6a6",
      keyword: "#ff5792",
      string: "#00b368",
      number: "#5842ff",
      fn: "#0095a8",
      type: "#0094f0",
      variable: "#fa8900",
      constant: "#5842ff",
      operator: "#ff5792",
      tag: "#e64100",
      attribute: "#a88c00",
    },
  },
  {
    id: "light-pink",
    name: "Light Pink",
    mode: "light",
    tokens: {
      comment: "#ba9ab9",
      keyword: "#e17092",
      string: "#1f6e89",
      number: "#b08b35",
      fn: "#9d3c5e",
      type: "#9466aa",
      variable: "#9466aa",
      constant: "#b08b35",
      operator: "#777777",
      tag: "#e17092",
      attribute: "#8190a0",
    },
  },
  {
    id: "dark-magic-light",
    name: "Dark Magic Light",
    mode: "light",
    // Tinted the way Pink Candy Light is, not as published (user, 2026-10-10: "está muy fuerte el
    // violeta, la gracia es que quede como el pink"). The published lavender — #eaeaff under the
    // editor, #c6c6ff under the side bar, panel and menus, #a0a0fb hairlines — washed the whole
    // window violet. Now the theme's periwinkle (#6b6bff) laid onto white at 4%, 7%, 10% and 25%,
    // the same four strengths as Pink Candy's pink. `monacoSetup` paints the selection from `border`.
    tokens: {
      // `#23262c62`, laid onto the editor.
      comment: "#9e9fae",
      keyword: "#1b27db",
      string: "#ff00fb",
      number: "#ff006c",
      fn: "#9900ff",
      type: "#ea750e",
      variable: "#27cfa0",
      constant: "#ff006c",
      operator: "#ff6c00",
      tag: "#27cfa0",
      attribute: "#ff006c",
    },
  },
  {
    id: "escook-light-soft",
    name: "escook Light Soft",
    mode: "light",
    tokens: {
      comment: "#999999",
      keyword: "#ff3333",
      // `#1794faf0`, laid onto the editor.
      string: "#249afa",
      number: "#0025f5",
      fn: "#1da11d",
      type: "#1290bf",
      variable: "#27292f",
      constant: "#de5cff",
      operator: "#ff3333",
      tag: "#f92672",
      attribute: "#f77c00",
    },
  },
  {
    id: "pink-candy-light",
    name: "Pink Candy Light",
    mode: "light",
    // Tinted, not as published: the theme's own surfaces are white and grey (#fafbfc, #f3f3f3,
    // #cecece), its pink only on the status bar, the focus ring and the current line number — and in
    // an app whose accent stays the user's, none of that would show. So the four are that pink
    // (#ff1277) laid onto white at 4%, 7%, 10% (the strength of the theme's own selection) and 25%.
    tokens: {
      comment: "#adb1c2",
      keyword: "#f767bb",
      string: "#c69613",
      number: "#ff5c57",
      fn: "#09a1ed",
      type: "#2dae58",
      variable: "#565869",
      constant: "#27b0ac",
      operator: "#777777",
      tag: "#f767bb",
      attribute: "#27b0ac",
    },
  },
  {
    id: "i-light",
    name: "i Light",
    mode: "light",
    // Minimal by design: code is black, set apart by bold and italic rather than by hue, with one grey
    // for strings and a paler one for comments.
    tokens: {
      comment: "#bec9d3",
      keyword: "#000000",
      string: "#6b7a88",
      number: "#000000",
      fn: "#000000",
      type: "#000000",
      variable: "#000000",
      constant: "#000000",
      operator: "#000000",
      tag: "#000000",
      attribute: "#000000",
    },
  },
];

export const ALL_THEMES = [...DARK_THEMES, ...LIGHT_THEMES];

export const DEFAULT_DARK_THEME = "dbflow-dark";
export const DEFAULT_LIGHT_THEME = "dbflow-light";

export function themesFor(mode: "light" | "dark"): CodeTheme[] {
  return mode === "dark" ? DARK_THEMES : LIGHT_THEMES;
}

export function findTheme(id: string, mode: "light" | "dark"): CodeTheme {
  const pool = themesFor(mode);
  return pool.find((t) => t.id === id) ?? pool[0];
}

/** Monaco's name for a scheme, apart from its built-in `vs`/`vs-dark`. */
export function monacoThemeName(id: string): string {
  return `aidb-${id}`;
}

export interface TokenRule {
  /** Monaco token scope, e.g. `keyword` or `attribute.value`. `""` is the catch-all. */
  token: string;
  /** Hex with the `#`; Monaco wants it bare, so `monacoSetup` strips it. */
  foreground: string;
  fontStyle?: "italic";
}

/** How a scheme colours code, as Monaco's scope→colour rules. */
export function tokenRulesFor(theme: CodeTheme): TokenRule[] {
  return [
    { token: "", foreground: theme.tokens.variable },
    { token: "comment", foreground: theme.tokens.comment, fontStyle: "italic" },
    { token: "comment.doc", foreground: GROUND[theme.mode].textMuted, fontStyle: "italic" },
    { token: "keyword", foreground: theme.tokens.keyword },
    { token: "keyword.json", foreground: theme.tokens.constant },
    { token: "string", foreground: theme.tokens.string },
    { token: "string.key", foreground: theme.tokens.variable },
    { token: "string.value", foreground: theme.tokens.string },
    { token: "number", foreground: theme.tokens.number },
    { token: "regexp", foreground: theme.tokens.string },
    { token: "type", foreground: theme.tokens.type },
    { token: "type.identifier", foreground: theme.tokens.type },
    { token: "constant", foreground: theme.tokens.constant },
    { token: "function", foreground: theme.tokens.fn },
    { token: "identifier", foreground: theme.tokens.variable },
    { token: "variable", foreground: theme.tokens.variable },
    { token: "variable.predefined", foreground: theme.tokens.constant },
    { token: "operator", foreground: theme.tokens.operator },
    { token: "delimiter", foreground: GROUND[theme.mode].textMuted },
    // Monaco's own themes colour these three, and a longer scope wins over the ones above. Its SQL
    // grammar also calls JOIN, AND, IN and LIKE operators.
    { token: "string.sql", foreground: theme.tokens.string },
    { token: "operator.sql", foreground: theme.tokens.keyword },
    { token: "predefined.sql", foreground: theme.tokens.fn },
    { token: "delimiter.parenthesis", foreground: GROUND[theme.mode].textMuted },
    { token: "tag", foreground: theme.tokens.tag },
    { token: "metatag", foreground: theme.tokens.tag },
    { token: "attribute.name", foreground: theme.tokens.attribute },
    { token: "attribute.value", foreground: theme.tokens.string },
    { token: "annotation", foreground: theme.tokens.attribute },
  ];
}

/** Paints the window white or black. The accent goes on top: `applyAccent` in `lib/accent.ts`. */
export function applyGround(mode: "light" | "dark") {
  const root = document.documentElement.style;
  const ground = GROUND[mode];
  root.setProperty("--cf-surface", ground.surface);
  root.setProperty("--cf-surface-raised", ground.surfaceRaised);
  root.setProperty("--cf-border", ground.border);
  root.setProperty("--cf-text", ground.text);
  root.setProperty("--cf-text-muted", ground.textMuted);
}
