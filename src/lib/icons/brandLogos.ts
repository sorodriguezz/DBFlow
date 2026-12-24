/** A logo as the pieces of its `<svg>`: the vendor's own geometry, copied verbatim. */
export interface BrandLogo {
  /** Inner SVG markup, from the source set. Never built from user input — which is what makes
   * rendering it with `dangerouslySetInnerHTML` safe, the same argument `CatalogGlyph` makes. */
  body: string;
  /** The viewBox this was drawn in. */
  width: number;
  height: number;
}
