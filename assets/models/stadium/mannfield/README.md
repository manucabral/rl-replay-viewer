# Mannfield field surface

These two files were exported from the user's local Rocket League installation:

- `Grass_Base.pskx`: the consolidated grass surface from `EuroStadium_P.upk`.
- `FieldPattern_Classic_1x1.png`: its original field-pattern texture.

At runtime the viewer converts the PSKX mesh to Three.js coordinates and layers
it over the existing stadium. Existing collision, glass, walls and goals remain
unchanged.
