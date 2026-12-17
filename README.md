# Semiconductor Import Concentration

Interactive dashboard by Siva Srinivas Venigalla for Information Visualization.

Twelve selected importing economies, two semiconductor categories, 2015–2024.
The three linked views compare partner shares, incoming trade links, and
concentration over time. Top-three share and HHI are both available.

Data: importer-reported UN Comtrade records. Reporting basis, coverage,
concentration formulas, transit-hub caveats, and sources are documented on
the dashboard. `concentration.csv` contains the exported measures.

Open [the dashboard](https://sv2881.github.io/semiconductor-trade/) and
choose Memory chips, 2024 and China. Expand Compare concentration ranks
below the matrix to see how the denominator affects the comparison.
`rank_comparisons.csv` summarizes pairwise disagreements by product and year.
Use Tab to enter the matrix, the arrow keys to move and Enter to select.

This is a static website. Open `index.html` locally with its adjacent files,
or use the GitHub Pages deployment. D3 v7 is bundled for offline use.
