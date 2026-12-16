---
id: weather-forecast
title: Weather Forecast
category: Weather
---

![Fig 1. The Forecast popup with the Source selector](weather-forecast-1.jpg)

The **Forecast** popup shows the weather forecast for a location as a table of
the next twelve forecast periods. There are two ways to open it:

- **⋯ (More actions) → Weather Forecast** shows the forecast at your vessel's
  position.
- **Right-click the map → Weather Forecast** (press and hold on a touch screen)
  shows the forecast at that spot, so you can check conditions where you are
  heading rather than where you are.

The popup lists the location's latitude and longitude, then one column per
period with its time, **Temp**, **DewP** (dew point), wind **Speed**, **Dir**
(as a compass point such as SW) and **Gust**, **Hum.** (humidity), **Bar.**
(pressure) and **Rain**. Temperature and wind speed follow your unit settings.

The data comes from a **weather provider plugin** on your Signal K server, such
as `signalk-openweather-provider` or a regional service. The Weather Forecast
menu items only appear when the server offers the Weather API, and the popup
reports an error if no provider is installed.

**Choosing the source.** A **Source** line under the title names the provider
the forecast came from. When more than one provider is installed, Source is a
dropdown listing them all, with the server's default marked **(default)**.
Picking a different provider reloads the forecast from it, so you can compare
services side by side, for example a national weather service against a global
model. Freeboard remembers your choice **on this device only**: a helm display
and a phone can each keep their own. If the remembered provider is later
removed, the popup opens on the server default again.

The wind overlay on the map always uses the server's default provider (see
**Wind, Currents & Tides**).
