# Seeded error corpus

Small files with common TypeScript mistakes, used by the `error-explanations` benchmark. Each line
that should produce a diagnostic ends with `// @expect <code>`. The corpus was written from general
knowledge of frequent mistakes; a few codes are intentionally *not* in Koda's error catalog
(e.g. 2366, 2556, 2774) so catalog coverage is measured, not assumed.

These files are compiled together with Koda's default compiler options (strict).
