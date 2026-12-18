// Declared here rather than through `types: ["vite/client"]`: Vite's client declarations pull the
// Node-side Vite typings into the renderer program, and the renderer must not have them. Add the
// single declarations the renderer needs as it grows.
declare module '*.css'
