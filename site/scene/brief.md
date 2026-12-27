# Winter landing page review prompt

Act as the environment artist and frontend engineer for the Solid Tiga
0.3.0 documentation. Work directly in Blender 5.3 through a dedicated
Baku CLI session. Read the current scene and inspect the rendered site before
editing. Keep a copy of the previous export for comparison.

## Art direction

Frame a Nordic A-frame chalet at blue hour. A trail of boot prints leads up
four timber steps to a warm glazed door. Make the door about two metres tall
and put the lanterns around waist height. Let a continuous snow cap roll over
the ridge. Give the snow a cold sky-facing edge, a blue shaded underside and
contact shadows where wood meets snow. Break up repeated branch silhouettes.
Separate the near firs, distant forest and mountain ridges by depth and value.
Keep the warmest light at the entrance. The aurora should drift above the roof.

Keep the left side of the desktop frame quiet enough to read the headline,
release and both actions. On a phone, put the roof below the actions. Keep
the scene controls reachable. Make the motion serve the lesson. Show the same
Solid signal changing the windows, lanterns and light on the snow.

## Review loop

1. Inspect the mesh bounds, scale, vertex colors, material slots and camera.
   Check the ridge, glazing, stair treads, tree roots and lamp bases up close.
   Fix floating parts, visible gaps, repeated geometry and light leaks.
2. Check the Blender preview and the actual glTF in the browser. Keep the
   six named mesh groups, with point colors on every vertex. Aim for a GLB
   under 3 MiB. Keep the preview camera out of the web export.
3. Inspect 1440 × 880 and 390 × 844 captures with the lights on and off. Move
   the pointer to the edges, scroll, pause and enable reduced motion. Verify
   readable navigation, no horizontal scrolling and no control overlap.
4. Test WebGPU and WebGL 2, the still fallback and the brightness control.
   Record which tests used a software adapter. Refresh both stills after
   changing the geometry. Recheck the exact same views after each correction.
   Report the visible differences, remaining limitations and build results.
