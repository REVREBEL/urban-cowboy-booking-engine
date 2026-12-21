"use client";

import React, { useCallback, useEffect, useState, useMemo } from "react";
import type { DashboardApi } from "../../../src/dashboard/api.ts";
import { useAdminProperty } from "../../lib/property-context.tsx";
import { useRateCardsFlag } from "../../lib/use-engine-options.ts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";
import { Button } from "../ui/button.tsx";
import { HexColorField } from "../ui/hex-color-field.tsx";
import { HumanSelect } from "../ui/human-select.tsx";
import {
  Palette,
  Type,
  Plus,
  RefreshCw,
  Upload,
  CheckCircle2,
  AlertCircle,
  Eye,
  Paintbrush,
  Sparkles,
} from "lucide-react";
import { normalizeUppercaseHex, isValidHex } from "../../lib/color-hex.ts";
import { cssFontFamilyWithFallback, normalizeCssFontFamilyStack, primaryCssFontFamily } from "../../../src/shared/font-css.ts";
import { NativeSelect } from "../ui/native-select.tsx";
import { Input } from "../ui/input.tsx";


type AppThemeTokenRow = { token: string; mapping: string; purpose: string };

const appThemeTokenRows: AppThemeTokenRow[] = [
  {
    "token": "--ap-border",
    "mapping": "`var(--border, #e5e5e5)`",
    "purpose": "Border color fallback used by blueprint sections and separators."
  },
  {
    "token": "--ap-button-accent",
    "mapping": "`var(--accent)`",
    "purpose": "Accent button background."
  },
  {
    "token": "--ap-button-accent-foreground",
    "mapping": "`var(--accent-foreground)`",
    "purpose": "Text/icon color on accent buttons."
  },
  {
    "token": "--ap-button-border-width",
    "mapping": "`1px`",
    "purpose": "Button border thickness."
  },
  {
    "token": "--ap-button-destructive",
    "mapping": "`var(--destructive)`",
    "purpose": "Destructive button background."
  },
  {
    "token": "--ap-button-destructive-foreground",
    "mapping": "`var(--destructive-foreground)`",
    "purpose": "Text/icon color on destructive buttons."
  },
  {
    "token": "--ap-button-disabled",
    "mapping": "`var(--muted)`",
    "purpose": "Disabled button background."
  },
  {
    "token": "--ap-button-disabled-foreground",
    "mapping": "`var(--muted-foreground)`",
    "purpose": "Disabled button text/icon color."
  },
  {
    "token": "--ap-button-icon-padding",
    "mapping": "`8px`",
    "purpose": "Button icon spacing/padding."
  },
  {
    "token": "--ap-button-outline",
    "mapping": "`var(--background, #fff)`",
    "purpose": "Outline button surface."
  },
  {
    "token": "--ap-button-outline-border",
    "mapping": "`var(--input, #aaa)`",
    "purpose": "Outline button border color."
  },
  {
    "token": "--ap-button-outline-foreground",
    "mapping": "`var(--foreground, #171717)`",
    "purpose": "Outline button text/icon color."
  },
  {
    "token": "--ap-button-padding",
    "mapping": "`calc(var(--spacing) * 4)`",
    "purpose": "Standard button padding scale."
  },
  {
    "token": "--ap-button-primary",
    "mapping": "`var(--primary)`",
    "purpose": "Primary button background."
  },
  {
    "token": "--ap-button-primary-foreground",
    "mapping": "`var(--primary-foreground)`",
    "purpose": "Text/icon color on primary buttons."
  },
  {
    "token": "--ap-button-radius",
    "mapping": "`var(--radius)`",
    "purpose": "Button corner radius."
  },
  {
    "token": "--ap-button-secondary",
    "mapping": "`var(--secondary)`",
    "purpose": "Secondary button background."
  },
  {
    "token": "--ap-button-secondary-foreground",
    "mapping": "`var(--secondary-foreground)`",
    "purpose": "Text/icon color on secondary buttons."
  },
  {
    "token": "--ap-card-border-width",
    "mapping": "`1px`",
    "purpose": "Card border thickness."
  },
  {
    "token": "--ap-card-padding",
    "mapping": "`calc(var(--spacing) * 9)`",
    "purpose": "Standard card padding."
  },
  {
    "token": "--ap-card-padding-compact",
    "mapping": "`12px` fallback at use site",
    "purpose": "Compact card padding; referenced with a local fallback rather than a global token declaration."
  },
  {
    "token": "--ap-card-radius",
    "mapping": "`var(--radius)`",
    "purpose": "Card corner radius."
  },
  {
    "token": "--ap-control-height",
    "mapping": "`54px` fallback at use site; a local rule also uses `calc(var(--spacing) * 10)`",
    "purpose": "Shared minimum/target height for form controls and toggles."
  },
  {
    "token": "--ap-control-py",
    "mapping": "`calc(var(--spacing) * 2)`",
    "purpose": "Vertical control padding."
  },
  {
    "token": "--ap-font-body",
    "mapping": "`var(--font-sans)`",
    "purpose": "Body copy font."
  },
  {
    "token": "--ap-font-button",
    "mapping": "`var(--font-serif)`",
    "purpose": "Button text font."
  },
  {
    "token": "--ap-font-eyebrow",
    "mapping": "`var(--font-mono)`",
    "purpose": "Eyebrow/overline font."
  },
  {
    "token": "--ap-font-headline",
    "mapping": "`var(--font-display)`",
    "purpose": "Headline/display font."
  },
  {
    "token": "--ap-font-label",
    "mapping": "`var(--font-serif)`",
    "purpose": "Form and interface label font."
  },
  {
    "token": "--ap-font-number",
    "mapping": "`var(--font-mono)`",
    "purpose": "Numeric/data font."
  },
  {
    "token": "--ap-font-subheading",
    "mapping": "`var(--font-serif)`",
    "purpose": "Subheading font."
  },
  {
    "token": "--ap-form-column-gap",
    "mapping": "`calc(var(--spacing) * 6)`",
    "purpose": "Horizontal gap between form columns."
  },
  {
    "token": "--ap-form-label-gap",
    "mapping": "`calc(var(--spacing) * 2)`",
    "purpose": "Gap between a field label and its control."
  },
  {
    "token": "--ap-form-row-gap",
    "mapping": "`calc(var(--spacing) * 6)`",
    "purpose": "Vertical gap between form rows."
  },
  {
    "token": "--ap-input-border-width",
    "mapping": "`1px`",
    "purpose": "Input/select/textarea border thickness."
  },
  {
    "token": "--ap-input-padding",
    "mapping": "`calc(var(--spacing) * 3)`",
    "purpose": "Input content padding."
  },
  {
    "token": "--ap-input-radius",
    "mapping": "`var(--radius)`",
    "purpose": "Input/select/textarea corner radius."
  },
  {
    "token": "--ap-list-hover-multiplier",
    "mapping": "`2`",
    "purpose": "Multiplier used by list-item hover treatment."
  },
  {
    "token": "--ap-muted",
    "mapping": "`#777` fallback at use site",
    "purpose": "Muted helper/status text where no explicit alias is declared in the blueprint. Semantically align with `--muted-foreground`."
  },
  {
    "token": "--ap-muted-foreground",
    "mapping": "`#737373` fallback at use site",
    "purpose": "Muted secondary text; semantically aligns with `--muted-foreground`."
  },
  {
    "token": "--ap-secondary-hover-strength",
    "mapping": "`10%`",
    "purpose": "Strength of secondary-surface hover adjustment."
  },
  {
    "token": "--ap-secondary-ink",
    "mapping": "`var(--foreground, #171717)`",
    "purpose": "Foreground/ink color on secondary surfaces."
  },
  {
    "token": "--ap-secondary-surface",
    "mapping": "`var(--background, #fff)`",
    "purpose": "Secondary surface background."
  },
  {
    "token": "--ap-section-gap",
    "mapping": "`calc(var(--spacing) * 6)`",
    "purpose": "Standard spacing between section elements."
  },
  {
    "token": "--ap-section-major-gap",
    "mapping": "`calc(var(--spacing) * 18)`",
    "purpose": "Larger separation between major sections."
  }
];

const legacyAppThemeTokenRows: AppThemeTokenRow[] = [
  {
    "token": "--ap-action-primary",
    "mapping": "Primary action; nearest current token `--ap-button-primary` → `--primary`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-action-primary-text",
    "mapping": "Primary action foreground; nearest `--ap-button-primary-foreground` → `--primary-foreground`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-action-emphasis",
    "mapping": "Emphasized action; nearest `--ap-button-accent` → `--accent`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-action-emphasis-text",
    "mapping": "Emphasized action foreground; nearest `--ap-button-accent-foreground` → `--accent-foreground`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-bg-surface",
    "mapping": "Surface background; nearest `--card` or `--background` depending on component layer.",
    "purpose": "Archived only; confirm per component"
  },
  {
    "token": "--ap-bg-surface-dark",
    "mapping": "Dark navigation/surface background; no direct current semantic alias.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-bg-surface-subtle",
    "mapping": "Subtle surface; nearest `--muted` or `--secondary`.",
    "purpose": "Archived only; confirm per component"
  },
  {
    "token": "--ap-border-subtle",
    "mapping": "Subtle border; nearest `--border`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-focus",
    "mapping": "Focus indicator; nearest `--ring`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-overlay-backdrop",
    "mapping": "Overlay backdrop; no direct semantic theme-editor token.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-radius-full",
    "mapping": "Fully rounded radius; no direct current semantic token (could be a fixed full-pill radius).",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-radius-lg",
    "mapping": "Large radius; nearest `--radius` only if a single global radius is intended.",
    "purpose": "Archived only; scale lost"
  },
  {
    "token": "--ap-radius-md",
    "mapping": "Medium radius; nearest `--radius` only if a single global radius is intended.",
    "purpose": "Archived only; scale lost"
  },
  {
    "token": "--ap-status-danger-text",
    "mapping": "Danger status foreground; nearest `--destructive-foreground` only where contrast semantics match.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-status-error-text",
    "mapping": "Error status foreground; nearest `--destructive-foreground` only where contrast semantics match.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-status-success-bg",
    "mapping": "Success status background; no direct current semantic token.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-status-success-text",
    "mapping": "Success status foreground; no direct current semantic token.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-status-warning-bg",
    "mapping": "Warning status background; no direct current semantic token.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-text-inverse",
    "mapping": "Inverse text; no direct current semantic token.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-text-muted",
    "mapping": "Muted text; nearest `--muted-foreground`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-text-primary",
    "mapping": "Primary text; nearest `--foreground`.",
    "purpose": "Archived only"
  },
  {
    "token": "--ap-text-secondary",
    "mapping": "Secondary text; nearest `--muted-foreground`.",
    "purpose": "Archived only"
  }
];

export interface ThemeLookups {
  borderStyles: Array<{ code: string; label: string; description: string }>;
  buttonStyles: Array<{ code: string; label: string; description: string }>;
  websafeFonts: Array<{ code: string; label: string; family: string }>;
}

export interface RefColor {
  id: string;
  code: string;
  name: string;
  hex_value: string;
  is_active: number;
}

export interface RefFont {
  id: string;
  code: string;
  name: string;
  css_family: string;
  source_uri?: string | null;
  file_path?: string | null;
  fallback_font_code: string;
  fallback_font_name?: string | null;
  fallback_css_family?: string | null;
  active: number;
}

export interface RefFontPair {
  id: string;
  code: string;
  name: string;
  primary_font_code: string;
  secondary_font_code: string;
  is_active: number;
}

export interface RefTheme {
  id: string;
  code: string;
  name: string;
  button_style_code: string;
  border_style_code: string;
  button_color_code: string;
  text_color_code: string;
  accent_color_code: string;
  card_fill_color_code: string | null;
  font_pair_code: string;
  is_active: number;
}

interface ThemesPanelProps {
  api: DashboardApi;
}

export function ThemesAndTypographyPanel({ api }: ThemesPanelProps) {
  const { currentProperty, tenantId, canEdit = true, authorizedPropertyId } = useAdminProperty();
  const isPortfolioAdmin = !authorizedPropertyId || authorizedPropertyId === "all";
  const canMutate = canEdit && isPortfolioAdmin;
  const { rateCardsEnabled, loading: rateCardsFlagLoading } = useRateCardsFlag();

  const [activeTab, setActiveTab] = useState<"appearance" | "fonts" | "app-tokens">("appearance");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Lookups and Lists
  const [lookups, setLookups] = useState<ThemeLookups>({
    borderStyles: [],
    buttonStyles: [],
    websafeFonts: [],
  });
  const [themes, setThemes] = useState<RefTheme[]>([]);
  const [colors, setColors] = useState<RefColor[]>([]);
  const [fonts, setFonts] = useState<RefFont[]>([]);
  const [fontPairs, setFontPairs] = useState<RefFontPair[]>([]);

  // Selected Theme for editing / live preview
  const [selectedThemeCode, setSelectedThemeCode] = useState<string>("");
  const [activeThemeForm, setActiveThemeForm] = useState<Partial<RefTheme>>({});

  // Sub-forms: Add Theme
  const [isAddingTheme, setIsAddingTheme] = useState(false);
  const [newThemeName, setNewThemeName] = useState("");
  const [newThemeCode, setNewThemeCode] = useState("");
  const [newThemeButtonStyle, setNewThemeButtonStyle] = useState("filled");
  const [newThemeBorderStyle, setNewThemeBorderStyle] = useState("single");
  const [newThemeButtonColor, setNewThemeButtonColor] = useState("");
  const [newThemeTextColor, setNewThemeTextColor] = useState("");
  const [newThemeAccentColor, setNewThemeAccentColor] = useState("");
  const [newThemeCardFillColor, setNewThemeCardFillColor] = useState<string | null>(null);
  const [newThemeFontPair, setNewThemeFontPair] = useState("");

  // Sub-forms: Add Color
  const [isAddingColor, setIsAddingColor] = useState(false);
  const [newColorName, setNewColorName] = useState("");
  const [newColorCode, setNewColorCode] = useState("");
  const [newColorHex, setNewColorHex] = useState("#000000");
  const [colorHexError, setColorHexError] = useState<string | null>(null);

  // Sub-forms: Add Font & Upload
  const [isAddingFont, setIsAddingFont] = useState(false);
  const [newFontName, setNewFontName] = useState("");
  const [newFontCode, setNewFontCode] = useState("");
  const [newFontCssFamily, setNewFontCssFamily] = useState("");
  const [newFontFallback, setNewFontFallback] = useState("sans_serif");
  const [fontUploadFile, setFontUploadFile] = useState<File | null>(null);
  const [isUploadingFont, setIsUploadingFont] = useState(false);
  const [uploadedFilePath, setUploadedFilePath] = useState<string | null>(null);

  // Sub-forms: Add Font Pair
  const [isAddingPair, setIsAddingPair] = useState(false);
  const [newPairName, setNewPairName] = useState("");
  const [newPairCode, setNewPairCode] = useState("");
  const [newPairPrimary, setNewPairPrimary] = useState("");
  const [newPairSecondary, setNewPairSecondary] = useState("");

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  const loadData = useCallback(async (preferredCode?: string) => {
    if (!rateCardsEnabled) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [lookupsRes, themesRes, colorsRes, fontsRes, pairsRes] = await Promise.all([
        api.get<ThemeLookups>("/api/admin/themes/lookups"),
        api.get<{ items?: RefTheme[]; themes?: RefTheme[] }>("/api/admin/themes"),
        api.get<{ items?: RefColor[]; colors?: RefColor[] }>("/api/admin/themes/colors"),
        api.get<{ items?: RefFont[]; fonts?: RefFont[] }>("/api/admin/themes/fonts"),
        api.get<{ items?: RefFontPair[]; fontPairs?: RefFontPair[] }>("/api/admin/themes/font-pairs"),
      ]);

      const loadedThemes = themesRes.items ?? themesRes.themes ?? [];
      const loadedColors = colorsRes.items ?? colorsRes.colors ?? [];
      const loadedFonts = fontsRes.items ?? fontsRes.fonts ?? [];
      const loadedPairs = pairsRes.items ?? pairsRes.fontPairs ?? [];

      setLookups(lookupsRes);
      setThemes(loadedThemes);
      setColors(loadedColors);
      setFonts(loadedFonts);
      setFontPairs(loadedPairs);

      if (loadedThemes.length > 0) {
        const targetCode = preferredCode || selectedThemeCode;
        const matched = loadedThemes.find((t) => t.code === targetCode) || loadedThemes[0];
        setSelectedThemeCode(matched.code);
        setActiveThemeForm(matched);
      } else {
        setSelectedThemeCode("");
        setActiveThemeForm({});
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load themes data";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [api, selectedThemeCode, rateCardsEnabled]);

  useEffect(() => {
    if (rateCardsFlagLoading) return;
    if (!rateCardsEnabled) {
      setLoading(false);
      setThemes([]);
      setColors([]);
      setFonts([]);
      setFontPairs([]);
      return;
    }
    void loadData();
  }, [loadData, rateCardsEnabled, rateCardsFlagLoading]);

  // Color lookup map
  const colorMap = useMemo(() => {
    const map = new Map<string, RefColor>();
    colors.forEach((c) => map.set(c.code, c));
    return map;
  }, [colors]);

  // Font map
  const fontMap = useMemo(() => {
    const map = new Map<string, RefFont>();
    fonts.forEach((f) => map.set(f.code, f));
    return map;
  }, [fonts]);

  // Font Pair map
  const fontPairMap = useMemo(() => {
    const map = new Map<string, RefFontPair>();
    fontPairs.forEach((p) => map.set(p.code, p));
    return map;
  }, [fontPairs]);

  // Handle selecting a theme
  const handleSelectTheme = (code: string) => {
    setSelectedThemeCode(code);
    const found = themes.find((t) => t.code === code);
    if (found) {
      setActiveThemeForm({ ...found });
    }
  };

  // Handle creating a new theme
  const handleCreateTheme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newThemeName.trim() || !newThemeCode.trim()) {
      setError("Theme name and code are required.");
      return;
    }
    setError(null);
    try {
      await api.post("/api/admin/themes", {
        code: newThemeCode.trim().toLowerCase(),
        name: newThemeName.trim(),
        button_style_code: newThemeButtonStyle,
        border_style_code: newThemeBorderStyle,
        button_color_code: newThemeButtonColor || null,
        text_color_code: newThemeTextColor || null,
        accent_color_code: newThemeAccentColor || null,
        card_fill_color_code: newThemeCardFillColor || null,
        font_pair_code: newThemeFontPair || null,
      });
      const created = newThemeCode.trim().toLowerCase();
      showSuccess(`Theme "${newThemeName}" created.`);
      setIsAddingTheme(false);
      setNewThemeName("");
      setNewThemeCode("");
      await loadData(created);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create theme");
    }
  };

  // Save current theme changes
  const handleSaveTheme = async () => {
    if (!activeThemeForm.code || !activeThemeForm.name) {
      setError("Theme code and name are required.");
      return;
    }
    setError(null);
    try {
      const payload = {
        name: activeThemeForm.name,
        button_style_code: activeThemeForm.button_style_code,
        border_style_code: activeThemeForm.border_style_code,
        button_color_code: activeThemeForm.button_color_code,
        text_color_code: activeThemeForm.text_color_code,
        accent_color_code: activeThemeForm.accent_color_code,
        card_fill_color_code: activeThemeForm.card_fill_color_code || null,
        font_pair_code: activeThemeForm.font_pair_code,
      };

      await api.patch(`/api/admin/themes/${encodeURIComponent(activeThemeForm.code)}`, payload);
      showSuccess(`Theme "${activeThemeForm.name}" updated successfully.`);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update theme");
    }
  };

  // Create new color
  const handleCreateColor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColorName.trim() || !newColorCode.trim()) {
      setError("Color name and code are required.");
      return;
    }
    if (!isValidHex(newColorHex)) {
      setError("A valid hexadecimal color (#RRGGBB) is required.");
      return;
    }
    setError(null);
    try {
      await api.post("/api/admin/themes/colors", {
        code: newColorCode.trim().toLowerCase(),
        name: newColorName.trim(),
        hex_value: normalizeUppercaseHex(newColorHex),
      });
      showSuccess(`Color "${newColorName}" created.`);
      setNewColorName("");
      setNewColorCode("");
      setNewColorHex("#000000");
      setIsAddingColor(false);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create color");
    }
  };

  // Handle font upload
  const handleUploadFontFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFontUploadFile(file);
    setUploadedFilePath(null);
    setIsUploadingFont(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      // Perform fetch via window.fetch directly or helper to preserve multipart boundary
      const res = await fetch("/api/admin/themes/fonts/upload", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(errJson.error || `Upload failed with status ${res.status}`);
      }

      const data = await res.json() as { file_path: string };
      setUploadedFilePath(data.file_path);
      showSuccess(`Font file uploaded: ${data.file_path}`);
      if (!newFontCssFamily) {
        // Derive family from filename
        const baseName = file.name.replace(/\.[^/.]+$/, "");
        setNewFontCssFamily(baseName);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Font upload failed");
    } finally {
      setIsUploadingFont(false);
    }
  };

  // Create new font
  const handleCreateFont = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploadingFont || !uploadedFilePath) {
      setError("Upload a font file successfully before registering it.");
      return;
    }
    if (!newFontName.trim() || !newFontCode.trim() || !newFontCssFamily.trim()) {
      setError("Font name, code, and CSS family are required.");
      return;
    }
    setError(null);
    try {
      await api.post("/api/admin/themes/fonts", {
        code: newFontCode.trim().toLowerCase(),
        name: newFontName.trim(),
        css_family: newFontCssFamily.trim(),
        file_path: uploadedFilePath,
        fallback_font_code: newFontFallback,
      });
      showSuccess(`Font "${newFontName}" registered.`);
      setNewFontName("");
      setNewFontCode("");
      setNewFontCssFamily("");
      setUploadedFilePath(null);
      setFontUploadFile(null);
      setIsAddingFont(false);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to register font");
    }
  };

  // Create new font pair
  const handleCreateFontPair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPairName.trim() || !newPairCode.trim() || !newPairPrimary || !newPairSecondary) {
      setError("Font pair name, code, and primary/secondary fonts are required.");
      return;
    }
    setError(null);
    try {
      await api.post("/api/admin/themes/font-pairs", {
        code: newPairCode.trim().toLowerCase(),
        name: newPairName.trim(),
        primary_font_code: newPairPrimary,
        secondary_font_code: newPairSecondary,
      });
      showSuccess(`Font Pair "${newPairName}" created.`);
      setNewPairName("");
      setNewPairCode("");
      setIsAddingPair(false);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create font pair");
    }
  };

  // Worker responses use fallback_font_code and fallback_css_family.
  const resolveFallback = (font?: RefFont | null) => {
    if (font?.fallback_css_family) return normalizeCssFontFamilyStack(font.fallback_css_family);
    if (font?.fallback_font_code === "serif") return "serif";
    if (font?.fallback_font_code === "monospace") return "monospace";
    if (font?.fallback_font_code === "cursive") return "cursive";
    return "sans-serif";
  };

  // Resolve active theme styles for Live Rate Card Preview
  const previewTheme = useMemo(() => {
    const btnColor = colorMap.get(activeThemeForm.button_color_code || "")?.hex_value || "#111111";
    const txtColor = colorMap.get(activeThemeForm.text_color_code || "")?.hex_value || "#111111";
    const accColor = colorMap.get(activeThemeForm.accent_color_code || "")?.hex_value || "#8B5A2B";
    const cardFill = activeThemeForm.card_fill_color_code
      ? colorMap.get(activeThemeForm.card_fill_color_code)?.hex_value || null
      : null;

    const pair = fontPairMap.get(activeThemeForm.font_pair_code || "");
    const primaryFont = pair ? fontMap.get(pair.primary_font_code) : null;
    const secondaryFont = pair ? fontMap.get(pair.secondary_font_code) : null;

    const primaryFamily = primaryFont
      ? cssFontFamilyWithFallback(primaryFont.css_family, resolveFallback(primaryFont))
      : "serif";
    const secondaryFamily = secondaryFont
      ? cssFontFamilyWithFallback(secondaryFont.css_family, resolveFallback(secondaryFont))
      : "sans-serif";

    return {
      btnStyle: activeThemeForm.button_style_code || "filled",
      borderStyle: activeThemeForm.border_style_code || "single",
      btnColor,
      txtColor,
      accColor,
      cardFill,
      primaryFamily,
      secondaryFamily,
    };
  }, [activeThemeForm, colorMap, fontPairMap, fontMap]);

  if (rateCardsFlagLoading) {
    return (
      <div className="flex items-center justify-center p-12 text-sm text-muted-foreground">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
        Checking Rate Cards &amp; Themes availability...
      </div>
    );
  }

  if (!rateCardsEnabled) {
    return (
      <div role="status" className="rounded-lg border border-border bg-muted/30 p-5 text-sm text-muted-foreground">
        <h2 className="font-semibold text-foreground">Themes and Typography is disabled</h2>
        <p className="mt-1">Enable Configurable Rate Cards in Engine Options before opening or changing the theme catalog.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12 text-sm text-muted-foreground">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
        Loading themes, colors, and typography settings...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Dynamic @font-face injection for uploaded fonts */}
      {fonts
        .filter((f) => Boolean(f.file_path) && f.active !== 0)
        .map((f) => (
          <style key={f.code}>{`
            @font-face {
              font-family: ${primaryCssFontFamily(f.css_family)};
              src: url("/api/admin/themes/fonts/file?path=${encodeURIComponent(f.file_path!)}");
              font-display: swap;
            }
          `}</style>
        ))}

      {/* Portfolio and role scope banners */}
      {!canEdit && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-border/80 bg-muted/40 p-3 text-xs text-muted-foreground">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Read-only access. Theme, color, and typography changes require an administrator.</span>
        </div>
      )}
      {!isPortfolioAdmin && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>You are viewing property &quot;{currentProperty.name}&quot;. Modifying tenant-wide themes, colors, and typography requires portfolio administrator privileges.</span>
        </div>
      )}

      {/* Top Banner / Notifications */}
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-primary/50 bg-primary/10 p-3 text-sm text-primary">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main Tabs: Appearance & Fonts */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "appearance" | "fonts" | "app-tokens")}>
        <div className="flex items-center justify-between border-b border-border pb-3">
          <TabsList className="bg-muted/40">
            <TabsTrigger value="appearance" className="flex items-center gap-2">
              <Palette className="h-4 w-4" />
              <span>Appearance</span>
            </TabsTrigger>
            <TabsTrigger value="fonts" className="flex items-center gap-2">
              <Type className="h-4 w-4" />
              <span>Fonts & Typography</span>
            </TabsTrigger>
            <TabsTrigger value="app-tokens" className="flex items-center gap-2">
              <span>App Tokens</span>
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void loadData()}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        {/* ============================================================== */}
        {/* APPEARANCE TAB                                                 */}
        {/* ============================================================== */}
        <TabsContent value="appearance" className="space-y-8 pt-4">
          {/* Top Section: Theme Selector and Live Rate Card Preview */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Column: Theme Editor */}
            <div className="space-y-6 lg:col-span-7">
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Theme Configuration</h2>
                    <p className="text-xs text-muted-foreground">
                      Configure active colors, border styling, button treatment, and typography pair.
                    </p>
                  </div>
                  {/* Theme Selector & New Theme Action */}
                  <div className="flex items-center gap-2">
                    <div className="w-48">
                      <NativeSelect
                        className="w-full"
                        value={selectedThemeCode}
                        onChange={(e) => handleSelectTheme(e.target.value)}
                        disabled={themes.length === 0}
                      >
                        {themes.length === 0 ? (
                          <option value="">No themes available</option>
                        ) : (
                          themes.map((t) => (
                            <option key={t.code} value={t.code}>
                              {t.name} ({t.code})
                            </option>
                          ))
                        )}
                      </NativeSelect>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canMutate}
                      onClick={() => setIsAddingTheme(!isAddingTheme)}
                    >
                      <Plus className="mr-1 h-3.5 w-3.5" />
                      {isAddingTheme ? "Cancel" : "New Theme"}
                    </Button>
                  </div>
                </div>

                {/* Sub-form: Create New Theme */}
                {isAddingTheme && (
                  <form onSubmit={handleCreateTheme} className="mt-4 rounded-lg border border-border/80 bg-muted/20 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      New Theme
                    </h3>
                    <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="text-xs font-medium text-foreground">Theme Name</label>
                        <Input
                          type="text"
                          required
                          placeholder="e.g. Desert Modern"
                          className="mt-1 w-full"
                          value={newThemeName}
                          onChange={(e) => setNewThemeName(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-foreground">Theme Code</label>
                        <Input
                          type="text"
                          required
                          placeholder="e.g. desert_modern"
                          className="mt-1 w-full"
                          value={newThemeCode}
                          onChange={(e) => setNewThemeCode(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium text-foreground">Button Style</label>
                        <NativeSelect
                          className="mt-1 w-full"
                          value={newThemeButtonStyle}
                          onChange={(e) => setNewThemeButtonStyle(e.target.value)}
                        >
                          {lookups.buttonStyles.map((bs) => (
                            <option key={bs.code} value={bs.code}>
                              {bs.label || (bs as any).name || bs.code}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-foreground">Border Style</label>
                        <NativeSelect
                          className="mt-1 w-full"
                          value={newThemeBorderStyle}
                          onChange={(e) => setNewThemeBorderStyle(e.target.value)}
                        >
                          {lookups.borderStyles.map((bs) => (
                            <option key={bs.code} value={bs.code}>
                              {bs.label || (bs as any).name || bs.code}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-foreground">Button Color</label>
                        <NativeSelect
                          className="mt-1 w-full"
                          value={newThemeButtonColor}
                          onChange={(e) => setNewThemeButtonColor(e.target.value)}
                        >
                          <option value="">Select color...</option>
                          {colors.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({c.hex_value})
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-foreground">Text Color</label>
                        <NativeSelect
                          className="mt-1 w-full"
                          value={newThemeTextColor}
                          onChange={(e) => setNewThemeTextColor(e.target.value)}
                        >
                          <option value="">Select color...</option>
                          {colors.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({c.hex_value})
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-foreground">Accent Color</label>
                        <NativeSelect
                          className="mt-1 w-full"
                          value={newThemeAccentColor}
                          onChange={(e) => setNewThemeAccentColor(e.target.value)}
                        >
                          <option value="">Select color...</option>
                          {colors.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({c.hex_value})
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-foreground">Card Fill Color (Optional)</label>
                        <NativeSelect
                          className="mt-1 w-full"
                          value={newThemeCardFillColor || ""}
                          onChange={(e) => setNewThemeCardFillColor(e.target.value || null)}
                        >
                          <option value="">None (Card Surface Default)</option>
                          {colors.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({c.hex_value})
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-xs font-medium text-foreground">Font Pair</label>
                        <NativeSelect
                          className="mt-1 w-full"
                          value={newThemeFontPair}
                          onChange={(e) => setNewThemeFontPair(e.target.value)}
                        >
                          <option value="">Select font pair...</option>
                          {fontPairs.map((p) => (
                            <option key={p.code} value={p.code}>
                              {p.name} ({p.primary_font_code} / {p.secondary_font_code})
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    </div>
                    <div className="mt-4 flex justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setIsAddingTheme(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={!canMutate}>
                        Save Theme
                      </Button>
                    </div>
                  </form>
                )}

                {/* Theme Edit Form Fields */}
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-foreground">Theme Name</label>
                    <Input
                      type="text"
                      className="mt-1 w-full"
                      value={activeThemeForm.name || ""}
                      onChange={(e) =>
                        setActiveThemeForm({ ...activeThemeForm, name: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-foreground">Theme Code</label>
                    <Input
                      type="text"
                      disabled
                      className="mt-1 w-full bg-muted text-muted-foreground"
                      value={activeThemeForm.code || ""}
                    />
                  </div>

                  {/* Button Style */}
                  <div>
                    <label className="text-xs font-medium text-foreground">Button Style</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={activeThemeForm.button_style_code || "filled"}
                      onChange={(e) =>
                        setActiveThemeForm({
                          ...activeThemeForm,
                          button_style_code: e.target.value,
                        })
                      }
                    >
                      {lookups.buttonStyles.map((bs) => (
                        <option key={bs.code} value={bs.code}>
                          {bs.label || (bs as any).name || bs.code} ({bs.code})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {/* Border Style */}
                  <div>
                    <label className="text-xs font-medium text-foreground">Border Style</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={activeThemeForm.border_style_code || "single"}
                      onChange={(e) =>
                        setActiveThemeForm({
                          ...activeThemeForm,
                          border_style_code: e.target.value,
                        })
                      }
                    >
                      {lookups.borderStyles.map((bs) => (
                        <option key={bs.code} value={bs.code}>
                          {bs.label || (bs as any).name || bs.code} ({bs.code})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {/* Button Color */}
                  <div>
                    <label className="text-xs font-medium text-foreground">Button Color</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={activeThemeForm.button_color_code || ""}
                      onChange={(e) =>
                        setActiveThemeForm({
                          ...activeThemeForm,
                          button_color_code: e.target.value,
                        })
                      }
                    >
                      {colors.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.hex_value})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {/* Text Color */}
                  <div>
                    <label className="text-xs font-medium text-foreground">Text Color</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={activeThemeForm.text_color_code || ""}
                      onChange={(e) =>
                        setActiveThemeForm({
                          ...activeThemeForm,
                          text_color_code: e.target.value,
                        })
                      }
                    >
                      {colors.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.hex_value})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {/* Accent Color */}
                  <div>
                    <label className="text-xs font-medium text-foreground">Accent Color</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={activeThemeForm.accent_color_code || ""}
                      onChange={(e) =>
                        setActiveThemeForm({
                          ...activeThemeForm,
                          accent_color_code: e.target.value,
                        })
                      }
                    >
                      {colors.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.hex_value})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {/* Card Fill Color (Approved Schema: NULLABLE, never defaulted to button color) */}
                  <div>
                    <label className="text-xs font-medium text-foreground">
                      Card Fill Color (Optional)
                    </label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={activeThemeForm.card_fill_color_code || ""}
                      onChange={(e) =>
                        setActiveThemeForm({
                          ...activeThemeForm,
                          card_fill_color_code: e.target.value ? e.target.value : null,
                        })
                      }
                    >
                      <option value="">None (Card Surface Default)</option>
                      {colors.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.hex_value})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {/* Font Pair Selection */}
                  <div className="sm:col-span-2">
                    <label className="text-xs font-medium text-foreground">Font Pair</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={activeThemeForm.font_pair_code || ""}
                      onChange={(e) =>
                        setActiveThemeForm({
                          ...activeThemeForm,
                          font_pair_code: e.target.value,
                        })
                      }
                    >
                      {fontPairs.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.name} ({p.primary_font_code} / {p.secondary_font_code})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>

                <div className="mt-5 flex justify-end">
                  <Button size="sm" disabled={!canMutate || !activeThemeForm.code} onClick={() => void handleSaveTheme()}>
                    Save Theme Changes
                  </Button>
                </div>
              </div>
            </div>

            {/* Right Column: Live Rate Card Preview (Without redundant summary text) */}
            <div className="lg:col-span-5">
              <div className="sticky top-6 rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-semibold text-foreground">Live Rate Card Preview</h2>
                  </div>
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                    WYSIWYG Parity
                  </span>
                </div>

                {/* The Rate Card Container */}
                <div className="mt-4 flex justify-center p-3">
                  <div
                    className="relative w-full max-w-sm rounded-xl transition-all duration-200"
                    style={{
                      backgroundColor: previewTheme.cardFill || "var(--card, #ffffff)",
                      color: previewTheme.txtColor,
                      border:
                        previewTheme.borderStyle === "none"
                          ? "none"
                          : previewTheme.borderStyle === "double"
                            ? `4px double ${previewTheme.accColor}`
                            : `1px solid ${previewTheme.accColor}`,
                      padding: "1.5rem",
                    }}
                  >
                    {/* Header with Cowboy Typographic Pair */}
                    <div className="space-y-1">
                      <div
                        className="text-[11px] font-bold tracking-widest uppercase"
                        style={{
                          color: previewTheme.accColor,
                          fontFamily: previewTheme.secondaryFamily,
                        }}
                      >
                        Signature Experience
                      </div>
                      <h3
                        className="text-xl font-bold"
                        style={{
                          fontFamily: previewTheme.primaryFamily,
                          color: previewTheme.txtColor,
                        }}
                      >
                        The Master Suite
                      </h3>
                      <p
                        className="text-xs opacity-80"
                        style={{
                          fontFamily: previewTheme.secondaryFamily,
                        }}
                      >
                        Clawfoot soaking tub, cedar-paneled walls, and private veranda overlooking the estate grounds.
                      </p>
                    </div>

                    {/* Price Block */}
                    <div className="my-5 border-y border-border/40 py-3">
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className="text-2xl font-black"
                          style={{
                            fontFamily: previewTheme.primaryFamily,
                            color: previewTheme.txtColor,
                          }}
                        >
                          $495
                        </span>
                        <span
                          className="text-xs opacity-70"
                          style={{
                            fontFamily: previewTheme.secondaryFamily,
                          }}
                        >
                          / night
                        </span>
                      </div>
                      <div
                        className="mt-1 text-[10px] font-medium"
                        style={{
                          color: previewTheme.accColor,
                          fontFamily: previewTheme.secondaryFamily,
                        }}
                      >
                        Flexible cancellation • Breakfast included
                      </div>
                    </div>

                    {/* CTA Button styled directly by Theme settings */}
                    <div>
                      <Button
                        variant={previewTheme.btnStyle === "filled" ? "default" : "outline"}
                        className="w-full"
                        themePreview={{
                          backgroundColor: previewTheme.btnStyle === "filled" ? previewTheme.btnColor : "transparent",
                          borderColor: previewTheme.btnColor,
                          textColor: previewTheme.btnStyle === "filled" ? "#ffffff" : previewTheme.btnColor,
                          fontFamily: previewTheme.secondaryFamily,
                        }}
                      >
                        Reserve Suite
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Section: Color Palette Management (`ref_colors`) */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Color Palette</h2>
                <p className="text-xs text-muted-foreground">
                  Reference colors enforcing uppercase hexadecimal (#RRGGBB) format.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={!canMutate}
                onClick={() => setIsAddingColor(!isAddingColor)}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                {isAddingColor ? "Cancel" : "Add Color"}
              </Button>
            </div>

            {/* Add Color Form */}
            {isAddingColor && (
              <form onSubmit={handleCreateColor} className="mt-4 rounded-lg border border-border/80 bg-muted/20 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  New Reference Color
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-medium text-foreground">Color Name</label>
                    <Input
                      type="text"
                      required
                      placeholder="e.g. Saddle Tan"
                      className="mt-1 w-full"
                      value={newColorName}
                      onChange={(e) => setNewColorName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-foreground">Color Code</label>
                    <Input
                      type="text"
                      required
                      placeholder="e.g. saddle-tan"
                      className="mt-1 w-full"
                      value={newColorCode}
                      onChange={(e) => setNewColorCode(e.target.value)}
                    />
                  </div>
                  <div>
                    <HexColorField
                      label="HEX Value"
                      required
                      value={newColorHex}
                      onChange={(val) => setNewColorHex(val)}
                      onValidationChange={(isValid, err) => setColorHexError(isValid ? null : err)}
                      error={colorHexError}
                      helperText="Strict uppercase #RRGGBB"
                    />
                  </div>
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsAddingColor(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={!canMutate || Boolean(colorHexError)}>
                    Save Color
                  </Button>
                </div>
              </form>
            )}

            {/* Colors Grid */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {colors.map((c) => (
                <div
                  key={c.code}
                  className="flex flex-col items-center rounded-lg border border-border/70 p-2.5 text-center shadow-2xs transition-shadow hover:shadow-xs"
                >
                  <div
                    className="h-10 w-full rounded-md border border-black/10 shadow-2xs"
                    style={{ backgroundColor: c.hex_value }}
                  />
                  <span className="mt-2 text-xs font-medium text-foreground">{c.name}</span>
                  <span className="font-mono text-[10px] text-muted-foreground">{c.hex_value}</span>
                  <span className="text-[9px] text-muted-foreground/80">{c.code}</span>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* ============================================================== */}
        {/* FONTS TAB                                                      */}
        {/* ============================================================== */}
        <TabsContent value="fonts" className="space-y-8 pt-4">
          {/* Section 1: Font Pairs (`ref_font_pairs`) */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Font Pairs</h2>
                <p className="text-xs text-muted-foreground">
                  Pre-configured headline and body pairings for themes and rate cards.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={!canMutate}
                onClick={() => setIsAddingPair(!isAddingPair)}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                {isAddingPair ? "Cancel" : "Add Font Pair"}
              </Button>
            </div>

            {/* Add Font Pair Form */}
            {isAddingPair && (
              <form onSubmit={handleCreateFontPair} className="mt-4 rounded-lg border border-border/80 bg-muted/20 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  New Font Pair
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
                  <div>
                    <label className="text-xs font-medium text-foreground">Pair Name</label>
                    <Input
                      type="text"
                      required
                      placeholder="e.g. Modern Ranch"
                      className="mt-1 w-full"
                      value={newPairName}
                      onChange={(e) => setNewPairName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-foreground">Pair Code</label>
                    <Input
                      type="text"
                      required
                      placeholder="e.g. modern-ranch"
                      className="mt-1 w-full"
                      value={newPairCode}
                      onChange={(e) => setNewPairCode(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-foreground">Primary (Headline) Font</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={newPairPrimary}
                      onChange={(e) => setNewPairPrimary(e.target.value)}
                      required
                    >
                      <option value="">Select font...</option>
                      {fonts.map((f) => (
                        <option key={f.code} value={f.code}>
                          {f.name} ({f.css_family})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-foreground">Secondary (Body) Font</label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={newPairSecondary}
                      onChange={(e) => setNewPairSecondary(e.target.value)}
                      required
                    >
                      <option value="">Select font...</option>
                      {fonts.map((f) => (
                        <option key={f.code} value={f.code}>
                          {f.name} ({f.css_family})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setIsAddingPair(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={!canMutate}>
                    Save Font Pair
                  </Button>
                </div>
              </form>
            )}

            {/* Font Pairs List */}
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {fontPairs.map((pair) => {
                const primary = fontMap.get(pair.primary_font_code);
                const secondary = fontMap.get(pair.secondary_font_code);
                return (
                  <div key={pair.code} className="rounded-lg border border-border p-4 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-foreground">{pair.name}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{pair.code}</span>
                    </div>
                    <div className="mt-3 space-y-2 border-t border-border/50 pt-2 text-xs">
                      <div>
                        <span className="text-muted-foreground">Headline: </span>
                        <span className="font-medium text-foreground">
                          {primary?.name || pair.primary_font_code}
                        </span>
                        <span className="ml-1 text-[10px] text-muted-foreground">
                          ({primary?.css_family || "inherit"})
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Body: </span>
                        <span className="font-medium text-foreground">
                          {secondary?.name || pair.secondary_font_code}
                        </span>
                        <span className="ml-1 text-[10px] text-muted-foreground">
                          ({secondary?.css_family || "inherit"})
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: Fonts Registry & Upload (`ref_fonts`) */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Typography Registry</h2>
                <p className="text-xs text-muted-foreground">
                  Individual fonts, independent web-safe fallbacks, and tenant-scoped font file storage.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={!canMutate}
                onClick={() => { if (isUploadingFont) return; setUploadedFilePath(null); setFontUploadFile(null); setIsAddingFont(!isAddingFont); }}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                {isAddingFont ? "Cancel" : "Register Font"}
              </Button>
            </div>

            {/* Add Font & Upload Form */}
            {isAddingFont && (
              <form onSubmit={handleCreateFont} className="mt-4 rounded-lg border border-border/80 bg-muted/20 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                  Register Font & Upload
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                  <div>
                    <label className="text-xs font-medium text-foreground">Font Display Name</label>
                    <Input
                      type="text"
                      required
                      placeholder="e.g. Playfair Display"
                      className="mt-1 w-full"
                      value={newFontName}
                      onChange={(e) => setNewFontName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-foreground">Font Code</label>
                    <Input
                      type="text"
                      required
                      placeholder="e.g. playfair-display"
                      className="mt-1 w-full"
                      value={newFontCode}
                      onChange={(e) => setNewFontCode(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-foreground">CSS Font Family</label>
                    <Input
                      type="text"
                      required
                      placeholder="e.g. Playfair Display"
                      className="mt-1 w-full"
                      value={newFontCssFamily}
                      onChange={(e) => setNewFontCssFamily(e.target.value)}
                    />
                  </div>

                  {/* Independent Fallback Selection via sys_websafe_fonts */}
                  <div>
                    <label className="text-xs font-medium text-foreground">
                      Independent Fallback Font
                    </label>
                    <NativeSelect
                      className="mt-1 w-full"
                      value={newFontFallback}
                      onChange={(e) => setNewFontFallback(e.target.value)}
                    >
                      {lookups.websafeFonts.map((ws) => (
                        <option key={ws.code} value={ws.code}>
                          {ws.label || (ws as any).name || ws.code} ({ws.family || (ws as any).css_family || (ws as any).name})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  {/* Upload Font File (tenant-scoped storage key) */}
                  <div className="sm:col-span-2">
                    <label className="text-xs font-medium text-foreground">
                      Font File Upload (.woff2, .woff, .ttf, .otf)
                    </label>
                    <div className="mt-1 flex items-center gap-3">
                      <input
                        type="file"
                        accept=".woff2,.woff,.ttf,.otf"
                        className="text-xs text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-primary hover:file:bg-primary/20"
                        onChange={(e) => void handleUploadFontFile(e)}
                        disabled={!canMutate || isUploadingFont}
                      />
                      {isUploadingFont && (
                        <span className="flex items-center text-xs text-muted-foreground">
                          <RefreshCw className="mr-1 h-3 w-3 animate-spin" />
                          Uploading to storage...
                        </span>
                      )}
                    </div>
                    {uploadedFilePath && (
                      <p className="mt-1 text-[11px] font-mono text-primary">
                        Persisted tenant-scoped path: {uploadedFilePath}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" disabled={isUploadingFont} onClick={() => { setUploadedFilePath(null); setFontUploadFile(null); setIsAddingFont(false); }}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={!canMutate || isUploadingFont || !uploadedFilePath}>
                    Register Font
                  </Button>
                </div>
              </form>
            )}

            {/* Fonts List */}
            <div className="mt-4 divide-y divide-border/60">
              {fonts.map((f) => (
                <div key={f.code} className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{f.name}</span>
                      <span className="rounded bg-muted px-1.5 py-0.2 text-[10px] font-mono text-muted-foreground">
                        {f.code}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>CSS Family: <strong className="text-foreground">{f.css_family}</strong></span>
                      <span>Fallback: <strong className="text-foreground">{f.fallback_font_name || f.fallback_font_code}</strong></span>
                      {!f.file_path && !f.source_uri && <><span className="text-destructive">Font file missing</span><Button type="button" size="sm" variant="outline" disabled={!canMutate || isUploadingFont} onClick={() => { setNewFontName(f.name); setNewFontCode(f.code); setNewFontCssFamily(f.css_family); setNewFontFallback(f.fallback_font_code || "sans_serif"); setUploadedFilePath(null); setFontUploadFile(null); setIsAddingFont(true); }}>Attach font file</Button></>}
                      {f.file_path && (
                        <span className="font-mono text-[11px] text-primary">
                          Path: {f.file_path}
                        </span>
                      )}
                    </div>
                  </div>
                  {/* Visual Render Preview */}
                  <div className="rounded-md border border-border/70 bg-muted/10 px-3 py-1.5">
                    <p
                      className="text-base text-foreground"
                      style={{
                        fontFamily: cssFontFamilyWithFallback(f.css_family, resolveFallback(f)),
                      }}
                    >
                      Urban Cowboy Nashville
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* ============================================================== */}
        {/* APPLICATION TOKENS TAB                                        */}
        {/* ============================================================== */}
        <TabsContent value="app-tokens" className="space-y-6 pt-4">
          <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <h2 className="text-base font-semibold text-foreground">Application-specific theme tokens</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Reference for the admin application's <code>--ap-*</code> tokens, their semantic theme mappings, and intended use.
                </p>
              </div>
              <a
                href="/downloads/APP-THEME-TOKEN-MAP.md"
                download="APP-THEME-TOKEN-MAP.md"
                className="inline-flex h-9 shrink-0 items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                Download token map (.md)
              </a>
            </div>

            <div className="pt-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">Current blueprint tokens</h3>
                <span className="text-xs text-muted-foreground">{appThemeTokenRows.length} tokens</span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Application token</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Theme mapping / default</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Purpose</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {appThemeTokenRows.map((row) => (
                      <tr key={row.token} className="align-top">
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-foreground">{row.token}</td>
                        <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">{row.mapping}</td>
                        <td className="px-3 py-2.5 text-sm text-muted-foreground">{row.purpose}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="pt-6">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">Archived migration tokens</h3>
                <span className="text-xs text-muted-foreground">{legacyAppThemeTokenRows.length} legacy references</span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Legacy token</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Historical intent / nearest equivalent</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Purpose / status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {legacyAppThemeTokenRows.map((row) => (
                      <tr key={row.token} className="align-top">
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-foreground">{row.token}</td>
                        <td className="px-3 py-2.5 text-sm text-muted-foreground">{row.mapping}</td>
                        <td className="px-3 py-2.5 text-sm text-muted-foreground">{row.purpose}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}
