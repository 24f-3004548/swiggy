# Food image provenance

The SVG images directly under `public/food/` are original, project-owned vector illustrations
created for Swiggy Quad. They are stylized category illustrations, not
photographs or claims about a restaurant's actual plating. The same image is
used consistently for a restaurant and its menu items; descriptive text remains
the source of truth for the dish.

| Asset | Depicts |
| --- | --- |
| `biryani.svg` | Biryani and rice bowls |
| `dosa.svg` | South Indian dishes |
| `rolls.svg` | Kathi rolls |
| `salad.svg` | Salads and healthy bowls |
| `momos.svg` | Momos and Chinese dishes |
| `chai.svg` | Beverages and snacks |
| `desserts.svg` | Desserts |
| `thali.svg` | Thalis and North Indian meals |

No third-party image service or font is loaded at runtime.

## Photographs

Restaurant and menu item photos live in `public/food/photos/`. They are
openly licensed Wikimedia Commons photographs, stored locally and served from
this app. [asset-credits.md](asset-credits.md) lists the author, licence,
source and modifications for each file. The SVG illustrations above remain the
fallback when no photo matches or a photo fails to load.
