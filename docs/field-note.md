# A distant point made the whole scene look empty

The synthetic PLY has 262 points. When both engines frame its full extent, neither capture shows a foreground pixel. A 1% trim of the bounds used to place the camera brings the subject back into frame **without deleting any points**.

In the software WebGL2 captures, Spark then shows 34,359 foreground pixels and PlayCanvas shows 30,978. Each renderer received the same camera settings within each test. The counts show that the subject became visible; they are not a ranking of the two engines.

[Full-framing capture report](../evidence/outlier-full/report.json) · [Trimmed-camera capture report](../evidence/outlier-trimmed/report.json)
