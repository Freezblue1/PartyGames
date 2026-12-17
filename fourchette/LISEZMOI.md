# Fourchette

Le jeu de soirée des estimations. Une question dont la réponse est un nombre
(« Combien de marches pour monter au sommet de la tour Eiffel ? »). Chacun donne en secret une fourchette :
« entre 1 500 et 2 000 ».

## Les points

- À chaque question, **100 points** sont en jeu.
- Seuls ceux dont la fourchette contient la bonne réponse marquent. Ils se partagent les 100 points
  en proportion de la précision de leur fourchette : une fourchette deux fois plus étroite rapporte deux fois plus.
  Précisément, chacun reçoit une part proportionnelle à 1 / (nombre de valeurs couvertes), arrondie pour que le total fasse 100.
- Seul dans le bon : les 100 points. Personne : personne ne marque.
- Une fourchette d'un seul nombre, et c'est le bon : « Dans le mille » (succès du compte).

Exemple : réponse 1 665. Ana dit 1 500–2 000 (501 valeurs), Ben dit 1 600–1 700 (101 valeurs), Cléo dit 100–200 (ratée).
Ben prend 83 points, Ana 17, Cléo 0.

## Réglages (le modo)

- **Niveaux** : Facile, Moyen, Difficile, Expert, un ou plusieurs à la fois. Les questions faciles passent en premier.
- **Thèmes** : Calculs absurdes (combien de cure-dents pour faire le tour de la Terre…), Géo & voyages, Histoire, Sciences & nature, Corps humain, Sport, Cinéma, musique & jeux, Bouffe & boissons,
  Vie quotidienne (ou tous).
- **Nombre de questions**, **chrono** (aucun, 30, 45 ou 60 s), **mode apéro** (ceux qui ratent boivent une gorgée).
- **Questions maison** : chacun peut ajouter une question sur le groupe, avec sa réponse et son unité.
  Seul son auteur voit la réponse. Quand elle tombe, l'auteur ne joue pas (les règles Firebase l'en empêchent).

La réponse tombe dès que tout le monde a donné sa fourchette (ou à la fin du chrono). On voit alors la fourchette de chacun
sur une même ligne, avec la bonne réponse. La ligne passe en échelle logarithmique quand les fourchettes sont très différentes.

On peut taper « 1665 », « 1 665 », « 2,5 M » (millions), « 10 k » (milliers), « 3 B » ou « 3 milliards ».
Un mot après le nombre est une unité et il est ignoré : « 330 m » vaut 330.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La page |
| `app.js` | Toute la logique du jeu |
| `questions.js` | Les 241 questions (chiffres insolites, records idiots, calculs absurdes) : niveau, thème, question, réponse, unité, anecdote. À compléter librement |
| `style.css` | Le style |
| `config.js` | La config du projet Firebase |
| `manifest.webmanifest`, `sw.js`, `icon-*.png` | Ce qui permet d'installer le jeu comme une appli |

Les réponses doivent être des nombres entiers positifs. Pour une année, laisse l'unité vide (`""`) : elle s'affiche sans
espace (1789). Pour une grandeur précise, choisis une unité qui tombe juste (« 42 195 m » plutôt que « 42,195 km »).

Firestore : collection `fcRooms` (une partie), avec `players`, `guesses` (une fourchette par joueur et par question)
et `custom` (questions maison).

Grand écran : le modo trouve dans « Code de la partie » un lien qui finit par `-tv`.
Un seul téléphone : « Jouer à plusieurs sur un seul téléphone », chacun tape sa fourchette à son tour.

> Mise en ligne et règles Firebase : voir le [LISEZMOI à la racine](../LISEZMOI.md).
> Compte, couleur, groupes, sauvegardes et « Revoir » : communs à tous les jeux.
