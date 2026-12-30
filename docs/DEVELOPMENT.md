# TruckDeck : notes de développement

Plugin Stream Deck + pour Euro Truck Simulator 2 et American Truck Simulator : commandes avec état réel, instruments, délais et carte GPS en direct.

## Installation

1. Double-clique sur `dist/com.truckdeck.ets2.streamDeckPlugin` et accepte le profil **TruckDeck +**.
2. Ferme le jeu. Dans Stream Deck, sélectionne une touche TruckDeck et clique sur **Installer dans le jeu**.
3. Lance le jeu et accepte les fonctions avancées du SDK quand il le demande.

Le profil s'affiche tout seul au lancement du jeu. Pour l'essayer sans jouer, active **Mode démo** dans les réglages d'une touche.

## Utilisation

Glisse le doigt sur la bande tactile pour changer de page : Conduite, Carte, Feux et cabine, Remorque, Instruments, Vues et jeu, HaulMP.

| Molette | Tourner | Appuyer | Toucher l'écran |
|---|---|---|---|
| Régulateur | vitesse de consigne | activer / couper | reprendre |
| Rapport | monter / descendre | point mort | auto / manuel |
| Ralentisseur | plus / moins | frein moteur | couper |
| Trajet, Instruments | info suivante | acquitter l'alerte | temps du jeu / réel |
| Zoom carte | zoomer | nord ou cap en haut | zoom par défaut |
| Suspension | monter / descendre | hauteur de route | avant, arrière, remorque |

Sur une touche **Instrument**, un appui acquitte l'alerte qui clignote, sinon passe à la valeur suivante, sinon bascule entre temps du jeu et temps réel.

## HaulMP

L'action **HaulMP** (page 7 du profil) sert au multijoueur gratuit [HaulMP](https://haulmp.com/), un projet indépendant.

- **Session** : serveur et durée. Hors session, un appui lance HaulMP.
- **Tablette, Radio CB (maintenir pour parler), Tchat** : envoient la touche correspondante. Vérifie les trois touches dans les réglages : Tab est celle de HaulMP, X et Y sont des valeurs de départ.
- **Message** : écrit et envoie un texte de ton choix, 4 secondes minimum entre deux envois.
- **Signaler** : écrit `/report ` et te laisse compléter.
- **Carte en direct, Compagnies, Statistiques, Forum, Discord** : ouvrent les pages publiques.

HaulMP n'a pas d'API publique : le plugin ne peut pas afficher les autres joueurs sur ses touches. Il ne modifie ni le client ni ses fichiers. HaulMP a un anti-triche : demande à son équipe si la DLL et les touches simulées sont acceptées avant de jouer avec.

## Bon à savoir

- **Aucun raccourci clavier à configurer pour le camion.** Les commandes passent par le SDK officiel (entrées « semantical »). Tes réglages clavier et volant ne sont pas modifiés.
- **L'itinéraire est recalculé par le plugin.** Le SDK donne la destination et la distance restante, pas le tracé du GPS. Il peut donc différer du GPS du jeu, surtout avec des étapes ajoutées à la main.
- **La carte ne contient pas les cartes de mods.**
- Les données restent sur le PC : la DLL n'écoute que sur 127.0.0.1 (UDP 45210).

## Développement

| Commande | Effet |
|---|---|
| `npm run map` | régénère les cartes depuis les jeux installés, dans `%LOCALAPPDATA%\TruckDeck\maps` (après une mise à jour ou un DLC) |
| `npm run native` | compile la DLL du jeu (Visual Studio C++) |
| `npm run build` | assemble `com.truckdeck.ets2.sdPlugin` |
| `npm run pack` | crée le paquet pour le Marketplace dans `dist/`, sans carte |
| `npm run pack:perso` | même paquet avec tes cartes, dans `dist/perso/`, à ne pas diffuser |
| `npm test` | chaîne complète avec un faux Stream Deck et un faux jeu (jeu fermé) |

```
native/        DLL chargée par le jeu, SDK SCS 1.14, faux jeu de test
src/game.ts    réception de la télémétrie, envoi des commandes
src/controls.ts, metrics.ts, dials.ts   catalogues : tout ajout se fait ici
src/haulmp.ts  fonctions HaulMP ; native/gamekeys.cpp envoie les touches, seulement si le jeu est devant
src/map/       données, itinéraire et dessin de la carte (processus séparé)
src/render/    dessin des touches et de la bande tactile
scripts/       génération de la carte, du profil et du paquet
```

## SDK et DRM

- SDK Stream Deck **3** (`SDKVersion: 3`, `@elgato/streamdeck` 3.x), Stream Deck 7.1 minimum.
- Le DRM est appliqué par Elgato quand le paquet passe dans [Maker Console](https://docs.elgato.com/streamdeck/sdk/introduction/distribution/). Un paquet installé depuis `dist/` n'est pas protégé.
- Règles à garder : ne jamais modifier un fichier du plugin après installation, ne jamais lire `manifest.json` pendant l'exécution. `node test/drm.mjs` le vérifie.
- Avant de publier, envoie le paquet avec « Publish after review » décoché, puis essaie la version protégée depuis l'onglet Versions.

## Licences

SDK SCS (MIT), police Barlow (OFL), icônes Material Design Icons (Apache 2.0). L'extraction de carte utilise [truckermudgeon/maps](https://github.com/truckermudgeon/maps) (GPL-3.0) comme outil externe. Les fichiers `*.map` et leurs icônes viennent des fichiers de SCS Software : usage personnel, ils ne sont pas dans le paquet public.
