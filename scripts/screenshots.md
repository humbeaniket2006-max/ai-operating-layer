# Taking the README screenshots

The images in `docs/media` show a real server with demo data. Never use a real organization's data, and never
draw or edit an image.

1. Run the server [from source](../docs/self-hosting.md#run-from-source) with an empty database and
   `ORGROOT_PUBLIC_URL=https://orgroot.acme.example`.
2. Use names nobody can mistake for real ones: teams such as "Demo Platform", machines such as
   `demo-laptop-01`.
3. For each demo machine, make a folder with example MCP configs that hold made-up values, create a token,
   and run Doctor with `HOME` set to that folder and `--upload http://127.0.0.1:3000`. Findings and grades
   are then Doctor's own.
4. For AI cost, put demo rows into `cost_sources`, `cost_buckets` and `cost_sync` in that database.
5. Capture Overview, Findings, one machine and AI cost at a window width of 1360 pixels, full page, as PNG:
   `overview.png`, `findings.png`, `machine.png` and `cost.png`.
6. Write "Demo data" under every image that uses one.
7. Drop the database afterwards.
