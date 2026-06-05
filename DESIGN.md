---
name: Marvis Rewriter
colors:
  surface: '#f9f9f9'
  surface-dim: '#dadada'
  surface-bright: '#f9f9f9'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#f3f3f3'
  surface-container: '#eeeeee'
  surface-container-high: '#e8e8e8'
  surface-container-highest: '#e2e2e2'
  on-surface: '#1b1b1b'
  on-surface-variant: '#4c4546'
  inverse-surface: '#303030'
  inverse-on-surface: '#f1f1f1'
  outline: '#7e7576'
  outline-variant: '#cfc4c5'
  surface-tint: '#5e5e5e'
  primary: '#000000'
  on-primary: '#ffffff'
  primary-container: '#1b1b1b'
  on-primary-container: '#848484'
  inverse-primary: '#c6c6c6'
  secondary: '#5d5f5f'
  on-secondary: '#ffffff'
  secondary-container: '#dcdddd'
  on-secondary-container: '#5f6161'
  tertiary: '#000000'
  on-tertiary: '#ffffff'
  tertiary-container: '#1b1b1b'
  on-tertiary-container: '#848484'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#e2e2e2'
  primary-fixed-dim: '#c6c6c6'
  on-primary-fixed: '#1b1b1b'
  on-primary-fixed-variant: '#474747'
  secondary-fixed: '#e2e2e2'
  secondary-fixed-dim: '#c6c6c7'
  on-secondary-fixed: '#1a1c1c'
  on-secondary-fixed-variant: '#454747'
  tertiary-fixed: '#e2e2e2'
  tertiary-fixed-dim: '#c6c6c6'
  on-tertiary-fixed: '#1b1b1b'
  on-tertiary-fixed-variant: '#474747'
  background: '#f9f9f9'
  on-background: '#1b1b1b'
  surface-variant: '#e2e2e2'
  border-subtle: '#E5E5E5'
  surface-card: '#FFFFFF'
  text-placeholder: '#A3A3A3'
  error-red: '#EF4444'
  accent-glow: rgba(0, 0, 0, 0.05)
typography:
  headline-lg:
    fontFamily: Hanken Grotesk, sans-serif
    fontSize: 32px
    fontWeight: '700'
    lineHeight: '1.2'
  headline-md:
    fontFamily: Hanken Grotesk, sans-serif
    fontSize: 24px
    fontWeight: '600'
    lineHeight: '1.3'
  body-lg:
    fontFamily: Hanken Grotesk, sans-serif
    fontSize: 16px
    fontWeight: '400'
    lineHeight: '1.6'
  body-md:
    fontFamily: Hanken Grotesk, sans-serif
    fontSize: 14px
    fontWeight: '400'
    lineHeight: '1.5'
  label-sm:
    fontFamily: Hanken Grotesk, sans-serif
    fontSize: 12px
    fontWeight: '500'
    lineHeight: '1'
    letterSpacing: 0.05em
  headline-lg-mobile:
    fontFamily: Hanken Grotesk, sans-serif
    fontSize: 28px
    fontWeight: '700'
    lineHeight: '1.2'
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  container-max: 800px
  section-gap: 40px
  element-gap: 20px
  card-padding: 32px
  margin-mobile: 16px
  margin-desktop: 40px
---

## Brand & Style

This design system is built on a **Minimalist Modern** aesthetic, directly inspired by the Marvis assistant interface. It prioritizes clarity, focus, and a sense of effortless intelligence. The personality is professional yet approachable, tailored for e-commerce short-video creators who require a high-efficiency workspace that doesn't feel like a cluttered "back-office" tool.

The visual signature is defined by "breathing room"—generous whitespace that reduces cognitive load. It utilizes high-quality typography and soft, layered surfaces to create a sense of depth and premium quality. The emotional goal is to provide users with a "Zen-like" focused environment for creative script reconstruction.

## Colors

The palette is strictly monochromatic with high-contrast functional accents, ensuring a "Clean White" look.

- **Primary**: Solid Black (`#000000`). Used for primary action buttons, key icons, and high-emphasis text to provide a grounded, authoritative feel.
- **Secondary**: Light Gray (`#F4F4F4`). Used for secondary buttons and background fills for input areas to distinguish them from the pure white page background.
- **Neutral**: The system relies on pure white surfaces and a specific subtle gray for borders and dividers to maintain the "Marvis" aesthetic.
- **Functional Colors**: 
    - **Error Red**: Used specifically for backend error messaging and form validation.
    - **Accent Glow**: A soft black alpha-transparency used for hover states and focus rings.

## Typography

The typography uses a modern, clean sans-serif stack led by **Hanken Grotesk**. This choice provides the necessary geometric precision for a high-tech AI tool while remaining highly legible in Simplified Chinese.

- **Scale**: A strictly hierarchical scale is used to guide the user's eye from the module title to the specific script inputs.
- **Body Text**: Optimized for reading long-form scripts with a generous `1.6` line-height.
- **Labels**: All labels (e.g., "剧本原文", "洗稿风格选择") are rendered in a slightly heavier weight with subtle letter spacing to ensure they stand out as structural elements.
- **Chinese Fallback**: For Chinese characters, the system defaults to *PingFang SC* or *Microsoft YaHei* to maintain the clean sans-serif aesthetic.

## Layout & Spacing

The layout follows a **Single-Column Workbench** model. All elements are centered within a fluid container that caps at 800px to prevent script lines from becoming too long and unreadable.

- **Vertical Rhythm**: Large gaps (40px) between major functional sections (Input vs. Output) create the requested "breathing room."
- **Grid**: While not relying on a strict 12-column grid, the system uses a standard 8px spacing scale for all internal component dimensions.
- **Responsive Behavior**: 
    - **Desktop**: Centered column with wide margins.
    - **Tablet**: Container expands to 90% width.
    - **Mobile**: Margins shrink to 16px, and all stacked elements maintain full width.

## Elevation & Depth

Hierarchy is established through **Soft Ambient Shadows** and **Tonal Layering** rather than heavy borders.

- **Level 1 (Base)**: Pure white background.
- **Level 2 (Cards/Containers)**: Background white with a `0 4px 20px rgba(0,0,0,0.05)` shadow. This creates a "floating" effect, separating the active workspace from the page background.
- **Level 3 (Interactive Elements)**: Textareas and buttons use a very subtle `1px` border (`#E5E5E5`). Upon focus, they do not gain a heavy shadow, but rather a soft border color shift or a very light "bloom" effect to indicate activity without breaking the minimalist aesthetic.

## Shapes

The design uses a "High-Radius" language to feel friendly and modern.

- **Cards & Inputs**: A base radius of `16px` is applied to all container elements, including the main script textarea and the result display.
- **Buttons & Chips**: Smaller interactive elements follow the `rounded-lg` (16px) or full pill-shape where appropriate (e.g., for "copy" tags) to maintain consistency with the Marvis visual language.

## Components

### 剧本原文输入区 (Script Textarea)
- **Style**: Large 16px rounded corners, background `#FFFFFF`, border `1px solid #E5E5E5`.
- **States**: On focus, the border transitions to black with a subtle glow. The placeholder text uses `#A3A3A3`.

### 洗稿风格选择器 (Style Dropdown)
- **Style**: A clean select menu with a chevron icon. The dropdown menu itself must also have 16px rounded corners and the same soft box-shadow as the main cards.
- **Options**: Clear, high-contrast text with a `#F4F4F4` hover state for list items.

### 开始洗稿 (Primary Action Button)
- **Style**: Solid black background, white text, 16px rounded corners.
- **Loading State**: When active, the background remains black, the text changes to "DeepSeek 正在重构剧本...", and an indeterminate spinner icon appears. The button should have a `0.6` opacity to indicate the disabled state.

### 二创效果预览 (Result Card)
- **Style**: 16px rounded corners, soft shadow.
- **Features**: Includes a "复制" (Copy) button in the top right corner, styled as a secondary pill button. [break:1s] markers should be styled with a subtle background highlight (e.g., very light gray) to make them visible but non-intrusive.

### 错误提示 (Error Toast/Alert)
- **Style**: Inline red text (`#EF4444`) appearing directly below the primary button or inside the input area, ensuring high visibility during API failures.