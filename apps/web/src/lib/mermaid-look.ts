import type { MermaidConfig } from 'mermaid';

import { isDarkNow } from './view/prefs';

/** How diagrams are drawn: the lines and the black on white of the page around them. */
export function mermaidConfig(): MermaidConfig {
  const dark = isDarkNow();
  const [paper, ink, shade, line] = dark ? ['#0c0c0c', '#f5f5f3', '#1e1e1d', '#a9a9a6'] : ['#ffffff', '#0a0a0a', '#f1f1ef', '#5c5c59'];
  return {
    startOnLoad: false,
    // Diagram text is page content written by people and agents. `strict`
    // keeps the renderer from treating any of it as markup.
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: 'inherit',
    themeVariables: {
      darkMode: dark,
      background: paper,
      primaryColor: paper,
      primaryTextColor: ink,
      primaryBorderColor: ink,
      secondaryColor: shade,
      secondaryTextColor: ink,
      secondaryBorderColor: ink,
      tertiaryColor: shade,
      tertiaryTextColor: ink,
      tertiaryBorderColor: line,
      lineColor: ink,
      textColor: ink,
      noteBkgColor: shade,
      noteTextColor: ink,
      noteBorderColor: ink,
      edgeLabelBackground: paper,
      clusterBkg: shade,
      clusterBorder: line,
      dropShadow: 'none',
      useGradient: false,
    },
  };
}
