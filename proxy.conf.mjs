// Proxy for the Angular dev server (`npm start`). It passes everything that
// belongs to the Signal K server through the dev server's own origin, so the
// server's session cookie reaches every request and stream, and a sign-in
// lasts across reloads as it does when the server serves Freeboard.
//
// Target another server with SK_SERVER, e.g.
//   SK_SERVER=http://boat.local:3000 npm start
const target = process.env.SK_SERVER ?? 'http://localhost:3000';

// The discovery document at /signalk, and every top-level folder except the
// dev server's own: /signalk/…, /skServer/…, /plugins/…, /admin/… and
// webapps such as /@signalk/charts-provider-simple/…, which plotter
// extensions load from.
const SERVER_PATHS =
  '^/(?:signalk(?:$|\\?)|(?!(?:assets|media|node_modules|@vite|@fs|@id|@ng)/)(?:@[^/]+/)?[^/.]+/)';

export default {
  [SERVER_PATHS]: {
    target,
    // keep the Host header: the server builds the stream endpoints it
    // advertises from it, so they point back at the dev server
    changeOrigin: false,
    ws: true,
    secure: false
  }
};
