# Fond de carte local pour Transports FVG

Le module peut afficher un fond géographique derrière les itinéraires : routes, parcs, cours d’eau et littoral. Le fichier régional est le même pour tous les trajets. Le navigateur le demande au serveur Cornelius sans transmettre d’adresse, de coordonnées ni de cadrage à un service tiers. Le fond est facultatif : les tracés restent visibles s’il manque ou ne couvre pas la zone.

1. Téléchargez un extrait OpenStreetMap PBF du Frioul-Vénétie Julienne (par exemple l’[extrait régional](https://download.openstreetmap.fr/extracts/europe/italy/)). Installez `osmium` dans un environnement Python isolé.
2. À la racine de Cornelius : `python scripts/build-fvg-basemap.py fvg.osm.pbf /chemin/prive/fvg-basemap.geojson`.
3. Définissez `CORNELIUS_FVG_MAP_FILE=/chemin/prive/fvg-basemap.geojson` pour Cornelius et redémarrez son serveur. Dans un conteneur, ce chemin doit désigner le fichier monté dans le conteneur.

Le serveur charge le fond au démarrage (2 Mio maximum) et ne transmet jamais d’autre fichier par cet endpoint. Le générateur n’a pas besoin d’adresses ou d’horaires et ne télécharge rien. Il simplifie le réseau : le fond donne un repère géographique, pas une carte de navigation exhaustive. Données © [les contributeurs OpenStreetMap](https://www.openstreetmap.org/copyright), sous ODbL. L’extrait et le fond dérivé ne sont pas inclus dans le dépôt.
