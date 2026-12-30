# TruckDeck: free Stream Deck + plugin for ETS2 and ATS

[English](#truckdeck-free-stream-deck--plugin-for-ets2-and-ats) · [Français](#version-française)

TruckDeck turns a Stream Deck + into a truck dashboard: real switches, live gauges and a moving GPS map for Euro Truck Simulator 2 and American Truck Simulator. It is free.

![Three TruckDeck pages in demo mode: Drive, Instruments and HaulMP](docs/preview.png)

## Why it exists

Several Stream Deck plugins already do part of this, at prices we find far too high for a gaming accessory. TruckDeck is our answer: the same kind of features, at no cost.

- **Free.** No paid version, no subscription, no locked feature.
- **Built with AI.** The code, the tests and this document were produced with Claude, an AI assistant, for a player who drives with a wheel and a Stream Deck +.
- **Local.** Truck data stays on your PC. There is no account and no tracking.

## What it does

The bundled profile has seven pages of eight keys and four dials. Swipe the touch strip to change page.

| Page | Keys | Dials |
| --- | --- | --- |
| Drive | Speed, rest timer, parking brake, engine, blinkers, hazards, lights | Cruise, gear, retarder, trip |
| Map | One live map across all eight keys | Zoom, trip, gauges, cruise |
| Lights and cab | Lights, high beams, flash, beacon, horns, cabin light, mirrors | Wipers, windows, radio, cruise |
| Trailer | Coupling, diff lock, lift axles, D / N / R, trailer brake | Suspension, gear, retarder, gauges |
| Instruments | RPM, fuel, temperatures, air, damage, delivery, arrival, income | Trip, gauges, cruise, retarder |
| Views and game | Cameras, activate, world map, quick save, screenshot | Radio, windows, wipers, trip |
| HaulMP | Session, tablet, CB radio, chat, messages, report, live map | Cruise, trip, radio, gauges |

### Truck controls

- Over 100 controls to place on any key: driving, lights, trailer, cab, cameras, radio and game.
- Switches show the truck’s real state, and blinker keys flash with the real blinkers.
- Commands go through the game’s official SDK, so there are no keyboard shortcuts to set up. Your wheel and keyboard settings are not changed.

### Live GPS map

- Roads, route, road numbers, cities, fuel stations, parking areas and the current speed limit.
- Covers ETS2 and ATS, with 12 zoom levels, north up or heading up.

### Gauges and timers

- Speed, RPM, fuel and range, AdBlue, air pressure, temperatures, battery, and damage to truck, trailer and cargo.
- Time to delivery, next rest and arrival, in game time or real time.
- Income, fines, tolls and ferry costs for the current job.
- Six looks: classic, ring, bars, digits, neon and solid, in any colour. Metric or imperial, 12 or 24 hour clock.

### Alerts

- The speedometer turns red over the limit.
- Keys flash red when the truck takes damage. This can be turned off key by key.
- Delivery and rest alerts blink until you tap them.

## HaulMP multiplayer

TruckDeck has a dedicated page for [HaulMP](https://haulmp.com/), the free multiplayer for ETS2.

| Key | What it does |
| --- | --- |
| Session | Shows your server and session time. Outside a session, a press starts HaulMP |
| Tablet | Opens the in-game HaulMP tablet |
| CB radio | Hold to talk. Shows your saved CB channel |
| Chat | Opens the chat |
| Message | Types and sends a phrase you chose, with a 4-second pause between two messages |
| Report | Types `/report` and lets you add the driver and the reason |
| Live map, companies, stats, forum, Discord | Open the public HaulMP pages |

Key presses are only sent while the game is in front, so nothing is typed into another window.

HaulMP has [no public API yet](https://docs.haullog.com/docs/overlay/multiplayer/), so other drivers cannot appear on the keys. TruckDeck is independent from HaulMP and does not modify its client. HaulMP uses an anti-cheat: ask its team whether SDK plugins and simulated keys are accepted before you drive with them.

## Install

You need Windows 10 or 11, the Stream Deck app 7.1 or later, and ETS2 or ATS from Steam.

1. Double-click the `.streamDeckPlugin` file and accept the TruckDeck + profile.
2. Close the game, select a TruckDeck key in the app and press **Installer dans le jeu** (install into the game).
3. Start the game and accept the advanced SDK features when it asks.

To try it without driving, turn on **Mode démo** (demo mode) in the settings of any key.

## Good to know

- The route is calculated by the plugin, because the SDK does not share the game’s own GPS line. It can differ, mostly when you add waypoints.
- The map is generated from the installed game files. It has to be rebuilt after a game update or a new map DLC, and it does not include map mods.
- The ready-made profile is for the Stream Deck +. On other models, you can place the key actions yourself.
- The plugin’s interface is in French only.

TruckDeck is an early version, tested mainly with a simulated game. On the HaulMP page, check that the tablet, CB and chat keys in the settings match yours.

It is built on Stream Deck SDK 3 and prepared for Elgato’s DRM protection, which [Elgato applies](https://docs.elgato.com/streamdeck/sdk/introduction/distribution/) to plugins uploaded to its Marketplace.

## Credits

SCS Telemetry SDK (MIT), Barlow font (OFL), Material Design Icons (Apache 2.0), and [truckermudgeon/maps](https://github.com/truckermudgeon/maps) (GPL-3.0) as an external map extraction tool. TruckDeck is a fan project, not affiliated with SCS Software, Elgato or HaulMP.

Source code and bug reports: [github.com/Forleyy/TRUCKDECK](https://github.com/Forleyy/TRUCKDECK). Building the plugin and the map is explained in the [developer notes](docs/DEVELOPMENT.md) (in French).

# Version française

TruckDeck transforme un Stream Deck + en tableau de bord de camion : de vrais interrupteurs, des instruments en direct et une carte GPS qui bouge, pour Euro Truck Simulator 2 et American Truck Simulator. Il est gratuit.

![Trois pages de TruckDeck en mode démo : Conduite, Instruments et HaulMP](docs/preview.png)

## Pourquoi ce projet

Plusieurs plugins Stream Deck font déjà une partie de tout ça, à des prix que nous trouvons beaucoup trop élevés pour un accessoire de jeu. TruckDeck est notre réponse : le même genre de fonctions, sans rien payer.

- **Gratuit.** Pas de version payante, pas d’abonnement, aucune fonction bloquée.
- **Développé avec l’IA.** Le code, les tests et ce document ont été produits avec Claude, un assistant IA, pour un joueur qui roule au volant avec un Stream Deck +.
- **Local.** Les données du camion restent sur ton PC. Il n’y a ni compte ni suivi.

## Ce qu’il fait

Le profil fourni compte sept pages de huit touches et quatre molettes. Glisse le doigt sur la bande tactile pour changer de page.

| Page | Touches | Molettes |
| --- | --- | --- |
| Conduite | Vitesse, repos, frein de parking, moteur, clignotants, warnings, feux | Régulateur, rapport, ralentisseur, trajet |
| Carte | Une seule carte en direct sur les huit touches | Zoom, trajet, instruments, régulateur |
| Feux et cabine | Feux, pleins phares, appel de phares, gyrophare, klaxons, plafonnier, rétroviseurs | Essuie-glaces, vitres, radio, régulateur |
| Remorque | Attelage, blocage de différentiel, essieux relevables, D / N / R, frein de remorque | Suspension, rapport, ralentisseur, instruments |
| Instruments | Régime, carburant, températures, air, dégâts, livraison, arrivée, gains | Trajet, instruments, régulateur, ralentisseur |
| Vues et jeu | Caméras, activer, carte du monde, sauvegarde rapide, capture | Radio, vitres, essuie-glaces, trajet |
| HaulMP | Session, tablette, radio CB, tchat, messages, signalement, carte en direct | Régulateur, trajet, radio, instruments |

### Commandes du camion

- Plus de 100 commandes à poser sur n’importe quelle touche : conduite, feux, remorque, cabine, caméras, radio et jeu.
- Les interrupteurs montrent l’état réel du camion, et les touches de clignotants battent avec les vrais clignotants.
- Les commandes passent par le SDK officiel du jeu : aucun raccourci clavier à créer. Tes réglages de volant et de clavier ne changent pas.

### Carte GPS en direct

- Routes, itinéraire, numéros de routes, villes, stations-service, parkings et limitation en cours.
- ETS2 et ATS, 12 niveaux de zoom, nord en haut ou cap en haut.

### Instruments et délais

- Vitesse, régime, carburant et autonomie, AdBlue, pression d’air, températures, batterie, dégâts du camion, de la remorque et de la cargaison.
- Temps avant livraison, prochain repos et arrivée, en temps du jeu ou en temps réel.
- Gains, amendes, péages et ferries de la mission en cours.
- Six styles : classique, anneau, barres, chiffres, néon et fond plein, dans la couleur de ton choix. Unités métriques ou impériales, horloge 12 ou 24 heures.

### Alertes

- Le compteur passe au rouge au-dessus de la limite.
- Les touches clignotent en rouge quand le camion prend un choc. C’est désactivable touche par touche.
- Les alertes de livraison et de repos clignotent jusqu’à ce que tu appuies dessus.

## Multijoueur HaulMP

TruckDeck a une page dédiée à [HaulMP](https://haulmp.com/), le multijoueur gratuit pour ETS2.

| Touche | Ce qu’elle fait |
| --- | --- |
| Session | Affiche ton serveur et la durée de la session. Hors session, un appui lance HaulMP |
| Tablette | Ouvre la tablette HaulMP dans le jeu |
| Radio CB | Maintenir pour parler. Affiche ton canal CB enregistré |
| Tchat | Ouvre le tchat |
| Message | Écrit et envoie une phrase choisie à l’avance, avec 4 secondes de pause entre deux messages |
| Signaler | Écrit `/report` et te laisse ajouter le conducteur et la raison |
| Carte en direct, compagnies, statistiques, forum, Discord | Ouvrent les pages publiques de HaulMP |

Les touches ne sont envoyées que si le jeu est au premier plan : rien n’est écrit dans une autre fenêtre.

HaulMP n’a [pas encore d’API publique](https://docs.haullog.com/docs/overlay/multiplayer/), donc les autres conducteurs ne peuvent pas apparaître sur les touches. TruckDeck est indépendant de HaulMP et ne modifie pas son client. HaulMP utilise un anti-triche : demande à son équipe si les plugins SDK et les touches simulées sont acceptés avant de rouler avec.

## Installation

Il faut Windows 10 ou 11, l’application Stream Deck 7.1 ou plus récente, et ETS2 ou ATS sur Steam.

1. Double-clique sur le fichier `.streamDeckPlugin` et accepte le profil TruckDeck +.
2. Ferme le jeu, sélectionne une touche TruckDeck dans l’application et clique sur **Installer dans le jeu**.
3. Lance le jeu et accepte les fonctions avancées du SDK quand il le demande.

Pour l’essayer sans rouler, active le **Mode démo** dans les réglages d’une touche.

## Bon à savoir

- L’itinéraire est calculé par le plugin, car le SDK ne donne pas le tracé du GPS du jeu. Il peut différer, surtout si tu ajoutes des étapes.
- La carte est générée depuis les fichiers du jeu installé. Il faut la refaire après une mise à jour ou un nouveau DLC de carte, et elle ne contient pas les cartes de mods.
- Le profil prêt à l’emploi est pour le Stream Deck +. Sur les autres modèles, tu peux poser les touches toi-même.
- L’interface du plugin est en français uniquement.

TruckDeck est une première version, testée surtout avec un jeu simulé. Pour la page HaulMP, vérifie que les touches tablette, CB et tchat des réglages sont bien les tiennes.

Il utilise le SDK Stream Deck 3 et il est prêt pour la protection DRM d’Elgato, qu’[Elgato applique](https://docs.elgato.com/streamdeck/sdk/introduction/distribution/) aux plugins envoyés sur son Marketplace.

## Crédits

SDK de télémétrie SCS (MIT), police Barlow (OFL), Material Design Icons (Apache 2.0) et [truckermudgeon/maps](https://github.com/truckermudgeon/maps) (GPL-3.0) comme outil externe d’extraction de carte. TruckDeck est un projet de fan, sans lien avec SCS Software, Elgato ou HaulMP.

Code source et signalement de bugs : [github.com/Forleyy/TRUCKDECK](https://github.com/Forleyy/TRUCKDECK). La compilation du plugin et de la carte est expliquée dans les [notes de développement](docs/DEVELOPMENT.md).
