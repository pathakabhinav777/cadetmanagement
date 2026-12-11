// Tailwind settings for cadetflow.css (built by tools/build_css.mjs; run `npm run build:css`
// after changing classes in index.html). Tailwind's default palettes are remapped so every
// utility class picks up the CadetFlow look (olive base, brass actions, NCC red, sage focus).
const path = require('node:path');
module.exports = {
  content: [path.join(__dirname, '..', 'index.html')],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Instrument Sans', 'system-ui', 'sans-serif'],
        mono: ['Instrument Sans', 'system-ui', 'sans-serif']
      },
      borderRadius: { md: '6px', lg: '8px', xl: '10px', '2xl': '14px' },
      colors: {
        // Olive army look (2026-12-11): olive-drab neutrals, brass actions, NCC red, olive green for
        // "present", and sage for links, focus and information (indigo and sky share it).
        slate:   { 50: '#F6F5EE', 100: '#EEEDE2', 200: '#DEDCC9', 300: '#C3C0A4', 400: '#A09D7E', 500: '#7C7A5E', 600: '#535539', 700: '#3A3E28', 800: '#262A1B', 900: '#1B1F13', 950: '#13160E' },
        amber:   { 50: '#FBF6E8', 100: '#F6EAC6', 200: '#EED793', 300: '#E5C46C', 400: '#D9B04F', 500: '#C99A35', 600: '#A97F27', 700: '#86631F', 800: '#5F4618', 900: '#3D2D10', 950: '#231A09' },
        rose:    { 50: '#FCF1EF', 100: '#F8DAD5', 200: '#F0B6AD', 300: '#E58E82', 400: '#D66556', 500: '#C24434', 600: '#A8322A', 700: '#842620', 800: '#5E1C18', 900: '#3D1310', 950: '#240B09' },
        emerald: { 50: '#F2F6EA', 100: '#DFE9CB', 200: '#C2D59C', 300: '#A3BF6E', 400: '#89A84F', 500: '#6F8F3A', 600: '#5A762E', 700: '#465C25', 800: '#34441C', 900: '#232E13', 950: '#141B0B' },
        indigo:  { 50: '#F0F6F3', 100: '#DCEBE4', 200: '#C2DCD0', 300: '#A9CDBF', 400: '#8FB8A8', 500: '#6E9C8A', 600: '#557F6E', 700: '#426455', 800: '#30493E', 900: '#20312A', 950: '#121D18' },
        sky:     { 50: '#F0F6F3', 100: '#DCEBE4', 200: '#C2DCD0', 300: '#A9CDBF', 400: '#8FB8A8', 500: '#6E9C8A', 600: '#557F6E', 700: '#426455', 800: '#30493E', 900: '#20312A', 950: '#121D18' },
        violet:  { 50: '#F3F1FC', 100: '#E3DEF8', 200: '#C8BEF1', 300: '#AC9EE8', 400: '#9483DE', 500: '#7C69D2', 600: '#6553B6', 700: '#4E4090', 800: '#392F69', 900: '#251F44', 950: '#161228' }
      }
    }
  }
};
