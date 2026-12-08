# TakoByte

The website for TakoByte — games, tools, and other projects.

## Overview

TakoByte is a personal projects site featuring a dark, single-stylesheet design with no external UI framework
dependencies. It showcases games, a homelab overview, public accounts, and links to where TakoByte's projects
can be found.

## Pages

- `index.html` — Home, About, Games, and Homelab sections
- `tako.html` — Public gaming and anime/visual novel accounts
- `stickyships.html` — Sticky Ships game page with screenshots
- `romulus.html` — Romulus (RomM client for the Steam Deck) page with screenshots and download links; images in `assets/img/romulus/`
- `privacy.html` — Privacy policy
- `hundredline/` — Hundred Line endings flowchart, copied from the [Hundredline-flowchart](https://github.com/Jackhiles/Hundredline-flowchart) repo. To update it, copy `index.html`, `style.css`, `script.js` and `data.js` from that repo into this folder.

## Features

- Sticky navigation bar with mobile hamburger menu
- Responsive layout for desktop and mobile
- Embedded Discord widget
- Screenshot gallery for Sticky Ships
- Homelab section listing self-hosted services (no direct links, for safety)

## Folder Structure

```
assets/
  css/
    style.css
  js/
    main.js
  img/
    gallery/
images/
videos/
hundredline/
index.html
tako.html
stickyships.html
privacy.html
README.md
```
