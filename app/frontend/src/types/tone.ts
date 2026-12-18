/**
 * The four tones an alert or a badge can carry (#601). A tone is a name, never a colour: the
 * wrappers pass it as `data-tone` and `assets/css/app.css` pairs it with the semantic ink and wash.
 */
export type Tone = 'ok' | 'attention' | 'err' | 'neutral'
