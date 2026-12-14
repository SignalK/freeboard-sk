# Freeboard-SK
Freeboard-SK is a stateless, multi-station, Openlayers based chart plotter for Signal K.
Use it to display:
- Resources _(i.e. routes, waypoints, notes, charts, etc)_
- Alarms & notifications
- AIS information
- Weather information

and more from any web enabled device.

![screen](https://github.com/user-attachments/assets/9b557a33-8a02-4a16-9f37-fd0cc82ab0f1)


See the [FAQs](https://github.com/SignalK/freeboard-sk/wiki) for more information.

## Features:

### Vessel / Chart Display:

Moving map display with:

- Multiple chart overlay using both of online and locally served charts 
- Radar overlay
- Built in support (no plugin required) for OpenStreetMap and OpenSeaMap(from Signal K server)  
- North-up / Vessel-up orientation   
- Moving Map / Moving Vessel
- Vessel Heading / Bearing lines
- Wind True / Apparent display
- Closest point of approach

and more.

Charts are sourced from the `/resources/charts` path on the Signal K server and the following chart types / sources are supported:

- Image tiles _(XYZ)_
- Vector Tiles _(MVT / PBF)_
- [S57 ENC's](#s57-charts) _(converted to vector tiles)_
- WMS _(Web Map Server)_
- WMTS _(Web Map Tile Server)_
- PMTiles _(ProtoMap files)_

---

### Resources:  

Freeboard-SK supports the creation, editing and deletion of all resource types defined in the Signal K specification that are available under the `/resources` path.

__Routes and Waypoints:__

_Path(s): `/resources/routes`, `/resources/waypoints`_

- Show / Hide Routes & Waypoints
- Set a Waypoint as a destination
- Set an active Route
- Select destination point along an Active Route
- Create / Edit / Delete Routes
- Create / Edit / Delete Waypoints
- Create Waypoint at current vessel position
- Import Routes and Waypoints from GPX files
- Attach Notes to Routes & Waypoints

__Notes and Regions:__

_Path(s): `/resources/notes`, `/resources/regions`_

- Display Notes and Regions
- View / Edit Note properties
- Draw Regions and attach Notes
- Add / Edit / Delete Notes
- Attach Notes to Regions

__Tracks:__

_Path(s): `/signalk/v2/api/tracks` (Track API), or `/resources/tracks` on older servers_

Freeboard-SK imports tracks from GPX and GeoJSON files and displays them. On a Signal K server whose Track API can store tracks (server 2.34 or later, with the Tracks plugin 3.3 or later), they are kept in the Track API. Tracks imported into earlier versions of Freeboard-SK under `/resources/tracks` are moved there once, when Freeboard-SK connects. For a signed-in user the move waits until their settings have been read from the server, so if that fails it runs on a later connection. A track the Track API won't accept stays where it was and is still listed. On older servers tracks are kept in the custom `/resources/tracks` collection.

- Show / Hide Tracks
- Delete Tracks

---

### Radar Overlay:  

Freeboard-SK supports the Signal K RADAR API which provides connection to radars via the MAYARA server.

> Note: Requires `signalk-container` & `@marineyachtradar/signalk-plugin` to be installed on the Signal K Server.

![image](https://github.com/user-attachments/assets/5b51f641-59e0-496c-bc10-a33b0a5ec692)

---

### Autopilot Console:  

Freeboard-SK supports the Signal K Autopilot API which enables common operations to be performed
including:
- Engage / Disengage the autopilot
- Setting the operation mode e.g. compass, route, gps, etc.
- Setting and adjusting the target heading
- Dodging obstacles

![image](https://github.com/user-attachments/assets/e771fa83-92cd-4e65-ad78-a349646049c8)

---

### Alarms and Notifications:

Freeboard-SK can display alarms _(visual and audio)_ & messages contained in *Notification* messages transmitted by the Signal K server.

Additionally you can set alarms, including _anchor watch_, as well as raise alarms such as _man overboard_, _sinking_, etc directly from the user interface.

Supported alarm types include:
- Depth
- Closest Approach
- Anchor drag / watch
- "Buddy" notifications
- All Signal K specification defined alarms.


Freeboard-SK also implements API endpoints to accept requests for raising and clearing Signal K specification defined alarms. 

_See OpenAPI documentation in Signal K Server Admin UI for details._


---

### History Playback

Freeboard-SK supports the Signal K `playback` api and can replay recorded time-series data captured on a Signal K server equipped with the `signalk-to-infludb` plugin.

---

### Screen Widgets:

If you have installed any plugins on your Signal K server that provide screen widgets, you can place them directly onto the chart screen.

Widgets sit in the corners and at the centre of the top and bottom edges of the screen _(the top-left corner is reserved for Freeboard's own menu)_.

![widgets](https://raw.githubusercontent.com/joelkoz/signalk-instrument-widgets/refs/heads/main/docs/screenshots/1_freeboard-widget.png)

**To add a widget**, press and hold an empty spot in any of these areas for at least 1.5 seconds (or right-click if you are using a mouse and keyboard). A short list of the widgets that fit there appears — choose one and it is added to your screen. As you add more, widgets stack neatly from the edge inward.

**To change or remove a widget** you have already placed, press and hold the widget itself for 1.5 seconds. This opens its settings, where you can adjust it (if it has any options) or remove it from the screen.

Your layout is remembered, so the widgets you place are still there the next time you open Freeboard-SK.

---

### S57 Charts

Freeboard-SK displays S57 ENC charts as vector tiles, rendered with S-52 style symbology.

The recommended way to get them is the [signalk-charts-provider-simple](https://github.com/dirkwa/signalk-charts-provider-simple) plugin, which converts S57 ENC's to vector tiles for you. Download charts from its built-in catalogs (e.g. NOAA ENC's) or upload a ZIP of your own `.000` files, and the converted charts appear in Freeboard-SK's chart list. Conversion runs in a container, so it also needs the `signalk-container` plugin and Docker or Podman on the server.

See [Open CPN chart sources](https://opencpn.org/OpenCPN/info/chartsource.html) for a list of locations to source charts.

_Note: Only unencrypted ENC's are supported (no S63 support)._

**_Requires: signalk-charts-provider-simple_**

![S57 chart](https://github.com/SignalK/freeboard-sk/assets/38519157/a93b3889-d1c8-4df7-9f6f-97a1666fbf77)

Rendering of the Shallow, safety and deep depths and can be configured in the settings dialog

![S57 Settings](https://github.com/SignalK/freeboard-sk/assets/38519157/0409492b-1ee7-4905-b5b0-e5fc8e68bc9a)

_Note: This functionality is not a replacement for official navigational charts_

---

### S-100 Charts

Freeboard-SK draws IHO S-100 charts (S-101 ENCs, S-102 depths, S-104 water levels and S-111 currents) with the IHO portrayal catalogues, unmodified, which the chart provider supplies.

> Material from IHO S-101 ENC Product Specification Edition 2.1.0. – November 2026 (Portrayal Catalogue & Feature Catalogue) is reproduced with the permission of the IHO Secretariat (Permission No 17/2026) acting for the International Hydrographic Organization (IHO), which does not accept responsibility for the correctness of the material as reproduced: in case of doubt, the IHO's authentic text shall prevail. The incorporation of material sourced from IHO shall not be construed as constituting an endorsement by IHO of this product.

The official version of the S-101 catalogues is the one in the [IHO GI Registry](https://registry.iho.int).

---

### Experiments: 

Features that are not ready for "prime time" are made available as experiments.

To make experimental features available from within the Freeboard-SK user interface, you need to ensure the **Experimental Features** option is checked in **Settings**.

_Note: Some experiments will require configuration of Freeboard-SK via the _Plugin Config_ screen of the Signal K Server Admin UI._

### Default Settings:

A server admin can preset the settings that people start with. This needs security enabled on the Signal K server, which only serves application data then. Freeboard-SK uses the settings stored as global application data on the Signal K server (`/signalk/v1/applicationData/global/freeboard/1.0.0`) whenever it has none of its own: neither saved in the browser nor, for a logged-in user, saved on the server.

To create them, set Freeboard-SK up as wanted while logged in, then copy the saved file `~/.signalk/applicationData/users/<user>/freeboard/1.0.0.json` to `~/.signalk/applicationData/global/freeboard/1.0.0.json`.

For a server where many people share one login, such as a public demo, add `"demoMode": true` to the `display` section of that global file. A logged-in user then keeps their settings in their browser: Freeboard-SK neither loads nor saves the account's settings, so one visitor's changes do not reach the next.

---

## System Requirements:

**Freeboard-SK requires _Signal K Server Version 2.0 or above**.


The following features require that the Signal K server have plugins / providers installed to service the following paths:

- `resources/charts` - Ability to view charts.

- `navigation/anchor`, `notifications/navigation/anchor` - Ability to set anchor alarm and display notifications.

- `notifications/environment/depth` - Display depth notifications.

- `signalk/v1/playback` (Playback API) - Replay of recorded vessel data.

- `vessels/self/track` - Display of vessel track stored on server.

- `vessels/self/navigation/course/calcValues` - Display of calculated course values such as DTG, XTE, etc.


### Recommended Plugins:

The plugins that add to Freeboard-SK (charts, tracks, weather, anchor alarm, radar, collision alerts and more) are listed as recommended on Freeboard-SK's page in the Signal K App Store, where they can be installed together.

---

## Development:

Freeboard-SK is an Angular project.

It is recommended that the Angular CLI be installed globally `npm i -g @angular/cli@latest` prior to following the steps below.

1. Clone this repository.

2. Run `npm i` to install project dependencies.

3. Run `npm start` or `ng serve` to start a development web server and then navigate to `http://localhost:4200/` to load the application. The application will automatically reload once you save changes to any of the source files.

### Note:

The Freeboard-SK application will look to connect to a Signal K server at the *ip address:port* contained in the url of your browser. 

In development mode you are able to specify the Signal K server host address and port you wish to connect to by editing the `DEV_SERVER` object in the `src/app/app.facade.ts` file.
```
DEV_SERVER { 
    host: '192.168.99.100', 
    port; 3000, 
    ssl: false 
}
```

_Note: These settings apply in **Development Mode** only!_

_They will __NOT__ apply when using **Production Mode**, the generated application will attempt to connect to a Signal K api / stream on the hosting server._

---

### Building a Release:

__Building the Application:__

To build all components of the application _(plugin and webapp)_ ready for release use the `npm run build:prod` command.

__Building components individually:__

- To build only the _webapp_ use the command `npm run build:web`.
- To build only the _helper plugin_ use the command `npm run build:helper`.

Built files _(for deployment)_ are placed in the following folders:
-  `/public` _(Freeboard-SK web app)_
-  `/plugin` _(Freeboard-SK plugin)_

__Building the NPM package:__

To build the NPM package use the `npm pack` command to:
1. Execute `npm run build:prod`
1. Create the NPM package (`.tgz`) file in the root folder of the project.

---

_**Freeboard-SK** is a port of http://www.42.co.nz/freeboard for use with Signal K communication protocols and server features._
