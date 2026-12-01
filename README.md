# PiP Browser

**PiP Browser est un navigateur Windows conçu pour regarder des vidéos en picture-in-picture pendant que l’on travaille ou joue aux jeux vidéo.**

Il affiche les vidéos dans des fenêtres flottantes qui restent au premier plan, au-dessus des autres applications. On peut ainsi suivre un tutoriel tout en utilisant un logiciel, ou regarder une vidéo pendant une partie, en gardant son activité principale à l’écran. La taille des fenêtres et leur opacité sont réglables pour adapter l’affichage à son espace de travail ou de jeu.

Une seule fenêtre s’ouvre au démarrage, sur la première page mémorisée ou sur YouTube au premier lancement. La commande **Nouvelle fenêtre** permet ensuite d’en ouvrir d’autres.

## Lancer

[Télécharger PiP Browser 1.0.1 pour Windows](https://github.com/MonsieurZalfa/PiP-Browser/releases/tag/v1.0.1)

Prérequis : Node.js LTS et npm.

```powershell
npm install
npm start
```

Créer un installateur Windows : `npm run pack`. Version portable : `npm run pack:portable` (résultat dans `release`).

## Utilisation

- Clique dans la barre d’adresse ou appuie sur **Ctrl+L** pour sélectionner l’adresse complète. Colle la nouvelle adresse puis appuie sur Entrée. **Ctrl+Alt+N** crée une fenêtre indépendante.
- **☆** ajoute la page courante aux favoris avec son titre ; **★** la retire. Le menu **Favoris**, également disponible près de l’horloge, permet d’ouvrir un favori dans cette fenêtre ou dans une nouvelle fenêtre, et de le supprimer. Les favoris sont communs à toutes les fenêtres et conservés dans `bookmarks.json` dans le dossier de données de l’application.
- Déplace la fenêtre en faisant glisser le logo **pip.** et redimensionne-la depuis ses bords. La barre de navigation est en haut, les commandes Studio en bas. La zone de contenu conserve le ratio 16:9 en navigation et adopte le format de la vidéo verticale en mode Vidéo.
- Les boutons **−** et **＋** diminuent ou augmentent la taille. Le panneau **Dimensions et proportions** donne aussi accès à ces commandes et au préréglage **640 px**.
- **Opacité** règle toute la fenêtre de 20 à 100 %.
- **Vidéo** isole le lecteur YouTube (y compris Shorts), Twitch ou TikTok, sans extraire ni télécharger le flux. Ce mode expérimental dépend de la structure du site et fonctionne sur une page contenant un lecteur, pas sur la page d’accueil.
- Un **double clic droit dans la page** bascule entre **vidéo + compact** et le **mode normal** si un lecteur YouTube, Shorts, Twitch ou TikTok est présent. Dans une page ordinaire, ou une page sans lecteur compatible, il active/désactive seulement **Compact**. Il agit seulement sur cette fenêtre. Le clic droit y est réservé à ce geste pour éviter que le menu du site intercepte le deuxième clic.
- Pour déplacer une fenêtre en mode normal, compact ou vidéo, maintiens le **clic droit dans le contenu** et glisse. Les petits mouvements de souris sont ignorés. Le relâchement après déplacement ne déclenche ni clic ni changement de mode. Le bouton gauche reste entièrement dédié à la page, y compris le maintien pour accélérer une vidéo YouTube. En mode jeu, utilise d’abord **Ctrl+Alt+G** pour reprendre le contrôle de la fenêtre : les clics y traversent la fenêtre vers le jeu.
- **Compact** masque la barre de commandes. **Ctrl+Alt+B** la réaffiche pour la dernière fenêtre active. Les boutons de taille sont distincts de ce mode.
- **Jeu** masque les commandes de toutes les fenêtres et laisse passer les clics vers le jeu. **Ctrl+Alt+G** quitte ce mode et restaure les barres précédemment visibles.
- **Ctrl+Alt+H** masque toutes les fenêtres d'un coup ; un second appui les réaffiche sans modifier leurs positions, tailles, opacités ou modes. Le menu PiP près de l'horloge propose aussi **Masquer / Afficher toutes les fenêtres**. Si le raccourci est occupé, **Ctrl+Alt+Maj+H** est essayé. Les fenêtres restent ouvertes et le son peut continuer. Une fenêtre créée pendant le masquage reste cachée jusqu'au réaffichage. Le masquage n'est pas conservé au redémarrage.
- **Ctrl+Alt+N** crée une fenêtre ; **Ctrl+Alt+Maj+R** récupère toutes les fenêtres, les replace sur l’écran principal et rétablit l’opacité à 100 %.
- L’icône **PiP près de l’horloge Windows** propose toutes ces commandes et permet de quitter l’application. Un double-clic sur l’icône récupère les fenêtres. Si un raccourci est occupé, un remplacement est essayé automatiquement : **Ctrl+Maj+F12** pour la récupération, et **Ctrl+Alt+Maj+lettre** pour les autres. Les raccourcis effectivement disponibles sont affichés dans le menu PiP et les infobulles. Aucun avertissement bloquant ne s’ouvre au démarrage.
- **Synchro** ouvre la synchro guilde : regarder la même vidéo YouTube que les autres membres de la guilde, avec une liste d'attente commune et une connexion Discord, sans compte à créer. L'option est désactivée par défaut. Voir [SYNCHRO.md](SYNCHRO.md).
- Fermer la dernière fenêtre quitte le logiciel. **Quitter** dans le menu près de l’horloge mémorise les réglages ; seule la première fenêtre enregistrée est rouverte au prochain lancement.

Positions, tailles, adresses et opacités sont stockées dans `windows.json` dans le dossier de données Electron de l’application. Les cookies sont conservés dans le profil `persist:browsing`, commun aux fenêtres. Les positions sont des positions de fenêtres, pas les positions de lecture des vidéos. Le mode jeu est désactivé à chaque lancement pour permettre de reprendre le contrôle.

En mode **Vidéo**, les vidéos verticales adaptent automatiquement la fenêtre à leur format, sans rogner l’image. **YouTube Shorts conserve un cadre 9:16 fixe** et la taille choisie pendant tout le défilement, même si le format du flux change. Sur TikTok, le format suit la vidéo et le lecteur isolé utilise les commandes vidéo natives. Quitter ce mode rétablit le format de navigation 16:9. Les sites peuvent demander une connexion ou limiter la lecture dans le navigateur intégré.

En **Vidéo + Compact** (double clic droit dans la page), les bords et les coins permettent de réduire la fenêtre jusqu’à **160 px de large**, soit environ **160 × 275 px** pour un Short. Réafficher les commandes agrandit temporairement la fenêtre pour les garder accessibles ; les masquer rétablit la petite taille. Les petites fenêtres sont conservées au redémarrage.

Sur TikTok, le mode **Vidéo** reconnaît aussi les **diaporamas photo** : les commandes du carrousel restent utilisables et le son est conservé. Le défilement vertical permet de passer entre publications vidéo et photo. Une publication non reconnue ou dont le chargement échoue ne bloque plus définitivement les suivantes ; la navigation est récupérable après quelques secondes.

Sur **YouTube Shorts et TikTok**, la molette, le défilement vertical du pavé tactile et les balayages sur écran tactile permettent de passer à la vidéo suivante ou précédente en mode Vidéo. Un geste continu n’avance qu’une fois. Les gestes reçus pendant une transition ne relancent pas la navigation ; sur Shorts, le lecteur partagé doit correspondre à la nouvelle adresse avant de s’afficher. Sur TikTok, le fil peut défiler même lorsque ses flèches de navigation sont absentes ou désactivées. Si TikTok ouvre une fenêtre de connexion, d’âge ou de partage, PiP revient automatiquement au mode normal pour la rendre utilisable ; réactive **Vidéo** après avoir terminé cette étape. L’image entière reste affichée, y compris pour les flux carrés ou en paysage.

Sur TikTok, les publications et les emplacements en cours de chargement conservent leurs dimensions de navigation pendant le passage en portrait et les réductions de taille. À petite taille, le lecteur affiche une page mise à l’échelle qui conserve une largeur suffisante pour la détection des publications par le site. Cela s’applique seulement à cette fenêtre en mode Vidéo ; le mode normal retrouve sa taille de page habituelle. Les boutons de navigation invisibles sont remplacés par le défilement du fil, pour éviter de sélectionner une vidéo préchargée que le site n’a pas activée.

Pendant le passage à une autre vidéo, la dernière image reste affichée pour éviter de faire réapparaître l’interface du site. Si aucune image décodée n’est disponible, un fond noir couvre cette attente.

## Diagnostic vidéo

Pour comprendre un blocage de lecture ou de défilement, ouvre **⋯ → Activer le diagnostic vidéo**, puis reproduis le problème. Depuis l’icône **PiP près de l’horloge → Diagnostic vidéo → Copier le rapport de diagnostic**, copie le rapport juste après le blocage. Ce menu reste accessible en mode Compact.

Le diagnostic est désactivé au démarrage et s’active séparément pour chaque fenêtre. Il conserve en mémoire un historique limité des gestes, transitions, médias sélectionnés et états de lecture, de son et de chargement. Il n’envoie rien automatiquement ; les paramètres des URL sont retirés du rapport. Arrêter le diagnostic conserve le rapport ; **Effacer le rapport** commence une nouvelle capture si le diagnostic est actif.

## Limites à vérifier sur la machine

Utilise le jeu en **fenêtré sans bordure**. L’affichage par-dessus le plein écran exclusif n’est pas garanti. Il faut tester les performances avec les jeux concernés, les écrans à différentes échelles Windows, la lecture YouTube et la connexion au compte Google (qui peut refuser un navigateur intégré). Les contenus protégés par DRM ne sont pas garantis. Plusieurs vidéos consomment davantage de ressources.

Le navigateur refuse les téléchargements et les permissions caméra, microphone, localisation et notifications. Les pages distantes sont isolées des commandes de l’application ; seules les URL HTTP/HTTPS sont acceptées. Ce prototype ne remplace pas un navigateur généraliste.

## Vérification

```powershell
npm test
npm run check
npm run test:smoke
npm run test:sync-smoke
npm run test:vertical-smoke
npm run test:feed-smoke
npm run test:tiktok-media-smoke
npm run test:diagnostics-smoke
npm run test:tiktok-layout-smoke
```

Essais manuels : deux lectures simultanées ; redimensionnement sur les huit bords/coins ; opacité indépendante ; clics transmis au jeu puis récupération au clavier et par l’icône ; fermeture et restauration de session ; déplacement entre écrans ; lecture après navigation ou rechargement.

Le test d’intégration `test:smoke` ouvre de vraies fenêtres Electron avec des pages de test locales et un profil isolé dans `.runtime`. Il ne vérifie pas la lecture YouTube réelle. Maximum : 12 fenêtres.

Voir [VERIFICATION.md](VERIFICATION.md) pour les résultats obtenus et les points restant à vérifier manuellement.

Pour participer au développement, voir le [guide de contribution](contribution.md).

## Mise à jour 0.1.1

Quitte l’ancienne version depuis le menu près de l’horloge avant de lancer `PiP Browser 0.1.1.exe`. Les fenêtres enregistrées par la version 0.1.0 sont rouvertes avec leurs adresses et une largeur limitée à 800 pixels. Leurs commandes sont réaffichées. Les nouvelles tailles choisies en 0.1.1 sont ensuite mémorisées normalement.

## Mise à jour 0.1.2

Quitte l’ancienne version depuis le menu près de l’horloge, puis lance `PiP Browser 0.1.2.exe`.

- Déplacer une fenêtre conserve désormais sa taille demandée, sans agrandissement cumulatif lié aux arrondis Windows.
- Le mode **Vidéo** affiche le lecteur au-dessus du reste de la page sans le déplacer dans le document ni recréer la vidéo. Cela évite le rognage de sa surface d’affichage par les conteneurs YouTube.
- Les tests incluent désormais des déplacements répétés et une vraie vidéo MP4 en lecture.

## Mise à jour 0.1.3

Quitte l’ancienne version depuis le menu près de l’horloge, puis lance `PiP Browser 0.1.3.exe`.

- Le mode vidéo se rétablit automatiquement si YouTube déplace, remplace ou masque son lecteur pendant un redimensionnement.
- Le double clic droit dans la page YouTube active **vidéo + compact** ; le même geste restaure le mode normal.

## Mise à jour 0.1.4

Quitte l’ancienne version depuis le menu près de l’horloge, puis lance `PiP Browser 0.1.4.exe`.

- Déplacement par clic gauche glissé depuis le contenu, même sans barre de commandes.
- Les clics courts conservent les liens, boutons et commandes de lecture habituels.
- Le double clic droit fonctionne sur les pages sans lecteur et y bascule seulement le mode compact.

## Mise à jour 0.1.5

Quitte l’ancienne version depuis le menu près de l’horloge, puis lance `PiP Browser 0.1.5.exe`.

- Le déplacement dans la page se fait avec le **bouton droit maintenu**, en laissant les interactions du bouton gauche au site.
- Le double clic droit change de mode uniquement après deux clics courts : un glissement ne le déclenche pas.
- Une seule fenêtre s’ouvre au démarrage, y compris après une session ayant plusieurs fenêtres.

## Mise à jour 0.1.6

L’application dispose de sa propre icône PiP, intégrée à l’exécutable Windows, aux fenêtres et à la zone près de l’horloge. Lance `PiP Browser 0.1.6.exe` après avoir quitté l’ancienne version.

Le dessin de l’icône Découpe se trouve dans `assets/icon.svg`. Sous Windows, `./scripts/build-icons.ps1` régénère les PNG et l’ICO multirésolution à partir de ce SVG avec l’Electron du projet.

## Mise à jour 0.1.7

Quitte l’ancienne version puis lance `PiP Browser 0.1.7.exe`.

- Le cadre et son repère de coin deviennent invisibles en mode compact ou vidéo. Les mêmes zones sur les bords et les coins permettent toujours de redimensionner la fenêtre.
- L’icône PiP est également affichée dans la barre supérieure de l’interface.

## Application installable (0.2.0)

Lancer **release/PiP-Browser-Setup-0.2.0-x64.exe** pour installer PiP Browser dans Windows avec ses raccourcis et son entrée de désinstallation. Quitter d'abord la version portable.

Les mises à jour sont recherchées automatiquement puis téléchargées en arrière-plan. Le bouton **↑** et le menu près de l'horloge permettent une vérification manuelle et proposent le redémarrage lorsqu'une version est prête.

La première version est publiée sur [GitHub Releases](https://github.com/MonsieurZalfa/PiP-Browser/releases/latest). Les mises à jour sont distribuées depuis ce dépôt public. Voir [INSTALLATION.md](INSTALLATION.md) pour l'installation et le workflow de publication.

## Mise à jour 0.2.1

- **Ctrl+Alt+H** masque toutes les fenêtres ; un second appui les réaffiche en conservant leurs positions, tailles, opacités et modes.
- La commande est aussi disponible dans le menu PiP près de l'horloge. Si le raccourci est occupé, **Ctrl+Alt+Maj+H** est essayé.
- La récupération des fenêtres réaffiche également les fenêtres masquées. Le masquage n'est pas conservé au redémarrage.
- Un [guide de contribution](contribution.md) décrit le travail à plusieurs sur le projet.

## Mise à jour 0.2.3 - Twitch

- Le double clic droit active vidéo + compact sur Twitch, et le même geste restaure la page normale.
- Le clic droit maintenu permet de déplacer la fenêtre Twitch. Ces gestes sont interceptés avant leur transmission au lecteur pour éviter les conflits avec ses contrôles.
- Le lecteur remplit directement la fenêtre PiP. Le mode Studio de Twitch reste utilisable et son réglage n’est pas modifié.
- Les correctifs de synchronisation récupérés avant cette mise à jour sont conservés.

## Mise à jour 0.2.4 - Favoris

- **☆ / ★** ajoute ou retire la page courante des favoris.
- Le menu **Favoris**, dans la barre de navigation et près de l’horloge, permet d’ouvrir une page dans la fenêtre actuelle ou une nouvelle fenêtre, et de la supprimer.
- Les favoris sont partagés entre toutes les fenêtres et conservés après fermeture de l’application.

## Mise à jour 0.2.5 - Shorts et TikTok

- Prise en charge des vidéos verticales YouTube Shorts et TikTok, et des diaporamas photo TikTok.
- Défilement à la molette, au pavé tactile et au toucher en mode Vidéo, avec une transition qui masque l’interface du site.
- Cadre 9:16 stable pour les Shorts et fenêtres Vidéo + Compact réductibles jusqu’à 160 px de large.
- Correction de la sélection des publications TikTok et du défilement dans les petites fenêtres ; les commandes natives des diaporamas restent utilisables.
- Diagnostic vidéo activable depuis **⋯** ou l’icône PiP près de l’horloge, avec un rapport copiable pour analyser les problèmes de lecture et de défilement.

## Version 1.0.0 - Studio

- Interface graphite et ambre, barre Studio adaptée aux petites fenêtres et six couleurs d’accent dans **Apparence Studio**.
- Nouveau logo et icônes Windows, sélection de l’adresse complète au premier clic et réglage du maintien au premier plan par fenêtre.
- Salons Synchro avec bouton **Rejoindre** visible même pour les titres longs.
- Fenêtre de mise à jour avec progression en direct et installation en un clic après vérification du téléchargement.

## Version 1.0.1 - Découpe

- Logo Découpe dans les fenêtres de PiP Browser et les icônes Windows.
- Accent Argent par défaut dans Studio. Les préférences d’apparence déjà enregistrées sont conservées.
