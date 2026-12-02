/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Bruno Ace SC"', '"Figtree"', 'system-ui', 'sans-serif'],
        sans: ['"Figtree"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Space Mono"', 'ui-monospace', 'monospace'],
      },
      // Design tokens for Bifrost (flat solid obsidian surfaces, logo-purple accent)
      colors: {
        'pill-bg': {
          DEFAULT: '#09090B',
          light: '#121216',
          dark: '#060608',
        },
        'pill-border': 'rgba(255, 255, 255, 0.1)',
        'pill-accent': {
          DEFAULT: '#7C5CBF',
          muted: '#9D82D8',
        },
        'pill-danger': {
          DEFAULT: '#dc2626',
          light: '#3f1518',
        },
        'pill-success': {
          DEFAULT: '#059669',
          light: '#123328',
        },
        'pill-warning': {
          DEFAULT: '#d97706',
          light: '#3a270b',
        },
        'pill-violet': {
          DEFAULT: '#7C5CBF',
          light: '#271e3b',
        },
        'pill-muted': {
          DEFAULT: 'rgba(255, 255, 255, 0.85)',
          light: 'rgba(255, 255, 255, 0.65)',
          lighter: 'rgba(255, 255, 255, 0.48)',
          lightest: 'rgba(255, 255, 255, 0.1)',
        },
      },
      spacing: {
        'pill-xs': '0.125rem',
        'pill-sm': '0.25rem',
        'pill-md': '0.5rem',
        'pill-lg': '0.75rem',
        'pill-xl': '1rem',
        'pill-2xl': '1.5rem',
        'pill-3xl': '2rem',
      },
      borderRadius: {
        'pill-sm': '0.5rem',
        'pill-md': '0.75rem',
        'pill-lg': '1rem',
        'pill-xl': '1.125rem',
        'pill-2xl': '1.25rem',
        'pill-3xl': '1.75rem',
        'pill-full': '9999px',
      },
      fontSize: {
        'pill-xs': ['10px', { lineHeight: '1.2', letterSpacing: '0.01em' }],
        'pill-sm': ['11px', { lineHeight: '1.3', letterSpacing: '0.01em' }],
        'pill-base': ['12px', { lineHeight: '1.4', letterSpacing: '0.01em' }],
        'pill-md': ['13px', { lineHeight: '1.4', letterSpacing: '0.02em' }],
        'pill-lg': ['18px', { lineHeight: '1.2', letterSpacing: '0.02em', fontWeight: '600' }],
      },
      animation: {
        'slide-up-fade': 'slideUpFade 0.28s ease-out',
      },
      keyframes: {
        slideUpFade: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}
