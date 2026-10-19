"""Esquemático eléctrico de la tablet de Ductobot: pantalla SSD1963 + touch ↔ ESP32-S3.
Para regenerarlo: pip install schemdraw matplotlib, luego python esquematico_pantalla.py esquematico_pantalla.png (o .svg)"""
import sys
import schemdraw
schemdraw.use("matplotlib")
import schemdraw.elements as elm

SALIDA = sys.argv[1] if len(sys.argv) > 1 else "esquematico_pantalla.png"
ROJO, GRIS = "#c0392b", "#666"
SEP = 0.6     # separación entre pines
GAP = 10      # largo de los cables entre la S3 y el módulo

# Renglones de arriba hacia abajo; un texto con "#" = título de grupo (renglón vacío)
FILAS = ["#bus de datos: 16 bits en paralelo (RGB565)",
         (4, "DB0"), (5, "DB1"), (6, "DB2"), (7, "DB3"), (15, "DB4"), (16, "DB5"), (17, "DB6"), (18, "DB7"),
         (8, "DB8"), (3, "DB9"), (9, "DB10"), (10, "DB11"), (11, "DB12"), (12, "DB13"), (13, "DB14"), (14, "DB15"),
         "#control del SSD1963",
         (39, "WR"), (40, "RS"), (41, "CS"), (42, "REST"), (48, "RD"),
         "#touch XPT2046 por SPI",
         (47, "T_CLK"), (21, "T_DIN"), (1, "T_DO"), (2, "T_CS"), (38, "T_IRQ"),
         "#alimentación de la lógica",
         ("3V3", "3.3V"), "#"]
N = len(FILAS)


def slot(fila):        # schemdraw cuenta los slots de abajo hacia arriba
    return f"{N - fila}/{N}"


def nombre(m):
    return m.replace(".", "")


schemdraw.config(fontsize=11, lw=1.2)
d = schemdraw.Drawing(show=False)

# ── ESP32-S3 ────────────────────────────────────────────────────────────────
pins_s3, pins_m = [], []
for i, f in enumerate(FILAS):
    if isinstance(f, str):
        continue
    g, m = f
    pins_s3.append(elm.IcPin(name=f"GPIO{g}" if isinstance(g, int) else g, side="right",
                             anchorname=f"s_{nombre(m)}", slot=slot(i)))
    pins_m.append(elm.IcPin(name=m, side="left", anchorname=f"m_{nombre(m)}", slot=slot(i)))

pins_s3 += [elm.IcPin(name="USB CH343", side="left", anchorname="s_usb", slot=slot(4)),
            elm.IcPin(name="3V3", side="left", anchorname="s_3v3b", slot=slot(24)),
            elm.IcPin(name="GPIO0", side="left", anchorname="s_gpio0", slot=slot(26)),
            elm.IcPin(name="GND", side="left", anchorname="s_gnd", slot=slot(29)),
            elm.IcPin(name="5V", side="bottom", anchorname="s_5v", slot="2/3")]
s3 = d.add(elm.Ic(pins=pins_s3, pinspacing=SEP, size=(6.5, N * SEP), leadlen=0.8, plblsize=10,
                  label="ESP32-S3\nDevKitC-1\nN16R8", lblsize=14).right())

# ── Módulo SSD1963 + XPT2046 ────────────────────────────────────────────────
pins_m += [elm.IcPin(name="LED_A", side="bottom", anchorname="m_led", slot="2/6"),
           elm.IcPin(name="5V", side="bottom", anchorname="m_5v", slot="4/6"),
           elm.IcPin(name="GND", side="right", anchorname="m_gnd", slot=slot(N - 2))]
x0, y0 = s3.absanchors["s_DB0"]
mod = d.add(elm.Ic(pins=pins_m, pinspacing=SEP, size=(6.5, N * SEP), leadlen=0.8, plblsize=10,
                   label="Módulo 5\"\nSSD1963 800×480\n+ touch XPT2046", lblsize=14).right()
            .anchor("m_DB0").at((x0 + GAP, y0)))

# ── Cables rectos S3 → módulo ───────────────────────────────────────────────
for i, f in enumerate(FILAS):
    if isinstance(f, str):
        y = y0 - (i - 1) * SEP
        d.add(elm.Label().at((x0 + GAP / 2, y)).label(f[1:], fontsize=10, color=GRIS))
        continue
    m = nombre(f[1])
    a, b = s3.absanchors[f"s_{m}"], mod.absanchors[f"m_{m}"]
    if m == "T_IRQ":
        d.add(elm.Line(ls="--").at(a).to(b).color(GRIS).label("cableado, no se usa", fontsize=8, ofst=0.05))
    elif m == "33V":
        d.add(elm.Line().at(a).to(b).color(ROJO).label("+3V3", fontsize=9, ofst=0.05))
    else:
        d.add(elm.Line().at(a).to(b))

# ── Lado izquierdo de la S3: USB a la Pi, pull-up de GPIO0, GND ─────────────
pu = s3.absanchors["s_usb"]
d.add(elm.Line().at(pu).left(2.5).label("cable USB", fontsize=9))
d.add(elm.Ic(pins=[elm.IcPin(name="", side="right", anchorname="u")], size=(3.6, 1.6), leadlen=0.4,
             label="Raspberry Pi 5\n/dev/ttyACM0", lblsize=10).right().anchor("u").at(d.here))
d.add(elm.Label().at((pu[0] - 3.2, pu[1] - 1.4)).label("datos y programación\n(nunca el USB nativo)", fontsize=8, color=GRIS))

p33, pg0 = s3.absanchors["s_3v3b"], s3.absanchors["s_gpio0"]
d.add(elm.Line().at(p33).left(1.6).color(ROJO))
nodo = d.here
d.add(elm.Dot())
d.add(elm.Line().left(1).color(ROJO))
d.add(elm.Tag().left().label("+3V3", fontsize=9).color(ROJO))
d.add(elm.Resistor().at(nodo).down(p33[1] - pg0[1]).label("4.7 kΩ", loc="bottom", fontsize=9))
d.add(elm.Line().right(1.6).to(pg0))
d.add(elm.Label().at((pg0[0] - 4.2, pg0[1] - 0.6)).label("pull-up: evita arrancar en modo descarga", fontsize=8, color=GRIS))
d.add(elm.Line().at(s3.absanchors["s_gnd"]).left(1))
d.add(elm.Ground())

# ── Riel de +5 V: LiPo → buck → capacitores → S3 y módulo ───────────────────
s5, m5, mled = s3.absanchors["s_5v"], mod.absanchors["m_5v"], mod.absanchors["m_led"]
y_riel = s5[1] - 1.6
x_buck = s3.absanchors["s_usb"][0] - 6

d.add(elm.Line().at(mod.absanchors["m_gnd"]).right(0.6))
d.add(elm.Ground())

bat = d.add(elm.Battery().at((x_buck - 4.5, y_riel - 2.6)).up(2.6).reverse()
            .label("LiPo 3S\n9.6–12.6 V", loc="bottom", fontsize=9))
d.add(elm.Ground().at((x_buck - 4.5, y_riel - 2.6)))
buck = d.add(elm.Ic(pins=[elm.IcPin(name="VIN", side="left", anchorname="vin"),
                          elm.IcPin(name="GND", side="bottom", anchorname="g"),
                          elm.IcPin(name="5V", side="right", anchorname="vout")],
                    size=(3.4, 2.4), leadlen=0.5).right()
             .anchor("vout").at((x_buck + 2, y_riel)))
d.add(elm.Label().at((buck.absanchors["vin"][0] + 2.2, y_riel + 1.6)).label("Buck 5 V 3 A", fontsize=11))
d.add(elm.Line().at(bat.end).to(buck.absanchors["vin"]))
d.add(elm.Ground().at(buck.absanchors["g"]))

d.add(elm.Line().at(buck.absanchors["vout"]).to((s5[0], y_riel)).color(ROJO))
d.add(elm.Dot())
d.add(elm.Line().at((s5[0], y_riel)).to(s5).color(ROJO))
d.add(elm.Line().at((s5[0], y_riel)).to((mled[0], y_riel)).color(ROJO).label("+5V", fontsize=10, color=ROJO))
d.add(elm.Dot())
d.add(elm.Line().at((mled[0], y_riel)).to(mled).color(ROJO))
d.add(elm.Line().at((mled[0], y_riel)).to((m5[0], y_riel)).color(ROJO))
d.add(elm.Line().at((m5[0], y_riel)).to(m5).color(ROJO))
d.add(elm.Label().at((mled[0] - 3.2, y_riel + 0.9)).label("LED_A va directo al 5 V,\nsin resistencia", fontsize=8, color=GRIS))

# Capacitores pegados al conector 5V del módulo
x = m5[0]
d.add(elm.Dot().at((x, y_riel)))
for i, (val, tipo) in enumerate([("1000 µF", "electrolítico"), ("2.2 µF", "cerámico"), ("0.22 µF", "cerámico")]):
    d.add(elm.Line().at((x, y_riel)).right(2.4).color(ROJO))
    x += 2.4
    if i < 2:
        d.add(elm.Dot())
    c = elm.Capacitor(polar=True) if i == 0 else elm.Capacitor()
    d.add(c.at((x, y_riel)).down(2).label(f"{val}\n{tipo}", loc="bottom", fontsize=8, ofst=0.15))
    d.add(elm.Ground())
d.add(elm.Label().at((m5[0] + 3.0, y_riel + 0.9)).label("pegados al conector 5V del módulo\n(quitan las barras blancas)", fontsize=8, color=GRIS))

# ── Notas ───────────────────────────────────────────────────────────────────
notas = ["Ductobot — pantalla 5\" SSD1963 a la ESP32-S3",
         "",
         "• Tierra común: buck, S3, módulo y Pi.",
         "• El pin 5V de la S3 es solo entrada (lo alimenta el buck).",
         "• RD (GPIO48) es obligatorio: sin él no se lee el ID.",
         "• DB8 → GPIO8 y DB9 → GPIO3 (no van en orden).",
         "• No usar GPIO 0, 35–37, 45, 46 para otra cosa.",
         "• T_IRQ no se usa: el touch se lee por presión."]
d.add(elm.Label().at((x_buck - 4, y0 - 9 * SEP)).label("\n".join(notas), halign="left", valign="top", fontsize=11))

if SALIDA.endswith(".png"):
    d.save(SALIDA, dpi=150)
else:
    d.save(SALIDA)
print("ok", SALIDA)
