import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef7ff',
          100: '#d9edff',
          500: '#1d7fd6',
          600: '#156bb8',
          700: '#125796',
          900: '#0c355c',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
