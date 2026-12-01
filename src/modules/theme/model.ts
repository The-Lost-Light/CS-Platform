export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";
export type ThemePalette = "blue" | "lavender" | "sage" | "slate";

interface ThemePaletteSwatch {
  value: ThemePalette;
  primary: string;
  tint: string;
  darkPrimary: string;
  darkTint: string;
  isDefault?: boolean;
}

export const DEFAULT_THEME_PALETTE: ThemePalette = "blue";

export const THEME_PALETTE_SWATCHES: readonly ThemePaletteSwatch[] = [
  {
    value: "blue",
    primary: "#4f7299",
    tint: "#d6e6f8",
    darkPrimary: "#85bfff",
    darkTint: "#224e84",
    isDefault: true,
  },
  {
    value: "lavender",
    primary: "#6e5c99",
    tint: "#e8dff9",
    darkPrimary: "#bfb0e6",
    darkTint: "#4a3b70",
  },
  {
    value: "sage",
    primary: "#46735e",
    tint: "#d6ede2",
    darkPrimary: "#98ccb2",
    darkTint: "#2e5241",
  },
  {
    value: "slate",
    primary: "#526073",
    tint: "#dee4ed",
    darkPrimary: "#b2bfd1",
    darkTint: "#3a4250",
  },
];

export const SUPPORTED_THEME_PALETTES: readonly ThemePalette[] = THEME_PALETTE_SWATCHES.map(
  (swatch) => swatch.value,
);

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

export function isThemePalette(value: unknown): value is ThemePalette {
  return SUPPORTED_THEME_PALETTES.some((palette) => palette === value);
}

export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  return systemPrefersDark ? "dark" : "light";
}

export const THEME_BOOTSTRAP_SCRIPT = `(()=>{try{const r=document.documentElement,s=typeof localStorage<"u"?localStorage:null,m=s?.getItem("cap.themeMode"),d=m==="dark"||(m!=="light"&&typeof matchMedia==="function"&&matchMedia("(prefers-color-scheme: dark)").matches);r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";const p=s?.getItem("cap.themePalette");r.dataset.themePalette=/^(${SUPPORTED_THEME_PALETTES.join("|")})$/.test(p||"")?p:${JSON.stringify(DEFAULT_THEME_PALETTE)};const l=s?.getItem("cap.languagePreference");let k=l==="en"||l==="zh-TW"?l:"";if(!k&&typeof navigator<"u"){const a=navigator.languages?.length?navigator.languages:[navigator.language||""];for(let i=0;i<a.length;i++){const g=a[i]||"";if(/^en(?:-|$)/i.test(g)){k="en";break}if(/^zh(?:-|$)/i.test(g)){k="zh-TW";break}}}r.lang=k==="zh-TW"?"zh-Hant":"en"}catch{}})();`;
