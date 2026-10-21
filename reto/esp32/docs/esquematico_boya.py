"""Esquemático eléctrico de la boya de Ductobot: ESP32 DevKit + MPU6050 + QMC5883L/HMC5883L + TDS Meter v1.0.
Para regenerarlo: pip install schemdraw matplotlib, luego python esquematico_boya.py esquematico_boya.png (o .svg)"""
import sys
import schemdraw
schemdraw.use("matplotlib")
import schemdraw.elements as elm

SALIDA = sys.argv[1] if len(sys.argv) > 1 else "esquematico_boya.png"
ROJO, GRIS, AZUL = "#c0392b", "#666", "#1f5fa8"
SEP = 0.8

schemdraw.config(fontsize=11, lw=1.2)
d = schemdraw.Drawing(show=False)


def tag(p, texto, color, largo=1.0):
    """Etiqueta de red (+3V3, GND) a la izquierda de un pin."""
    d.add(elm.Line().at(p).left(largo).color(color))
    d.add(elm.Tag().left().label(texto, fontsize=9).color(color))


# ── ESP32 DevKit ────────────────────────────────────────────────────────────
N = 12
esp = d.add(elm.Ic(pins=[
    elm.IcPin(name="GPIO21 (SDA)", side="right", anchorname="sda", slot=f"{N - 1}/{N}"),
    elm.IcPin(name="GPIO22 (SCL)", side="right", anchorname="scl", slot=f"{N - 2}/{N}"),
    elm.IcPin(name="GPIO34 (ADC1)", side="right", anchorname="adc", slot=f"{N - 8}/{N}"),
    elm.IcPin(name="USB (CP210x)", side="left", anchorname="usb", slot=f"{N - 1}/{N}"),
    elm.IcPin(name="3V3", side="left", anchorname="v33", slot=f"{N - 4}/{N}"),
    elm.IcPin(name="GND", side="left", anchorname="gnd", slot=f"{N - 6}/{N}"),
    elm.IcPin(name="GPIO2", side="left", anchorname="g2", slot=f"{N - 9}/{N}"),
], pinspacing=SEP, size=(8, N * SEP), leadlen=0.8, plblsize=10,
    label="ESP32 DevKit\nESP32-D0WD-V3\n(boya)", lblsize=14).right())

xe = esp.absanchors["sda"][0]
x_sda, x_scl = xe + 2.0, xe + 3.0
x_mod = xe + 7.5
y_top = esp.absanchors["sda"][1] + 3.0

# ── MPU6050 ─────────────────────────────────────────────────────────────────
pins_mpu = ["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"]
mpu = d.add(elm.Ic(pins=[elm.IcPin(name=n, side="left", anchorname=f"p_{n}") for n in reversed(pins_mpu)],
                   pinspacing=SEP, size=(6, len(pins_mpu) * SEP), leadlen=0.8, plblsize=10,
                   label="MPU6050\nacelerómetro +\ngiroscopio\n0x68", lblsize=12).right()
            .anchor("p_VCC").at((x_mod, y_top)))

# ── Magnetómetro (módulo "HMC5883L" con chip QMC5883L) ──────────────────────
pins_mag = ["VCC", "GND", "SCL", "SDA", "DRDY"]
y_mag = mpu.absanchors["p_INT"][1] - 2.0
mag = d.add(elm.Ic(pins=[elm.IcPin(name=n, side="left", anchorname=f"p_{n}") for n in reversed(pins_mag)],
                   pinspacing=SEP, size=(6, len(pins_mag) * SEP), leadlen=0.8, plblsize=10,
                   label="Magnetómetro\nQMC5883L\n(módulo HMC5883L)\n0x0D", lblsize=12).right()
            .anchor("p_VCC").at((x_mod, y_mag)))

# ── TDS Meter v1.0 + sonda ──────────────────────────────────────────────────
y_tds = mag.absanchors["p_DRDY"][1] - 2.2
tds = d.add(elm.Ic(pins=[elm.IcPin(name="A", side="left", anchorname="a"),
                         elm.IcPin(name="−", side="left", anchorname="menos"),
                         elm.IcPin(name="+", side="left", anchorname="mas"),
                         elm.IcPin(name="", side="right", anchorname="sonda")],
                   pinspacing=SEP, size=(6, 3 * SEP + 0.4), leadlen=0.8, plblsize=10,
                   label="TDS Meter v1.0\nsalida 0–2.3 V", lblsize=12).right()
            .anchor("mas").at((x_mod, y_tds)))
ps = tds.absanchors["sonda"]
d.add(elm.Line().at(ps).right(2.0).label("cable de la sonda", fontsize=8, ofst=0.1))
d.add(elm.Ic(pins=[elm.IcPin(name="", side="left", anchorname="e")], size=(2.6, 1.4), leadlen=0.1,
             label="Sonda TDS\n2 electrodos", lblsize=10).right().anchor("e").at(d.here))

# ── Bus I2C: SDA y SCL a los dos módulos ────────────────────────────────────
for nombre, x, pin_esp in [("SDA", x_sda, "sda"), ("SCL", x_scl, "scl")]:
    pe = esp.absanchors[pin_esp]
    destinos = [mpu.absanchors[f"p_{nombre}"], mag.absanchors[f"p_{nombre}"]]
    d.add(elm.Line().at(pe).to((x, pe[1])).color(AZUL))
    ys = [pe[1]] + [p[1] for p in destinos]
    d.add(elm.Line().at((x, max(ys))).to((x, min(ys))).color(AZUL))
    for p in destinos:
        d.add(elm.Dot().at((x, p[1])).color(AZUL))
        d.add(elm.Line().at((x, p[1])).to(p).color(AZUL))
d.add(elm.Label().at(((xe + x_sda) / 2, esp.absanchors["sda"][1] + 0.4)).label("I2C", fontsize=9, color=AZUL))
d.add(elm.Label().at((x_scl + 2.1, (mpu.absanchors["p_INT"][1] + mag.absanchors["p_VCC"][1]) / 2))
      .label("cruce sin punto = no se conectan", fontsize=8, color=GRIS))

# ── Alimentación de los módulos (etiquetas de red) ──────────────────────────
for m in (mpu, mag):
    tag(m.absanchors["p_VCC"], "+3V3", ROJO, 0.8)
    tag(m.absanchors["p_GND"], "GND", "black", 0.8)
tag(tds.absanchors["mas"], "+3V3", ROJO, 0.8)
tag(tds.absanchors["menos"], "GND", "black", 0.8)
d.add(elm.Label().at((mpu.absanchors["p_INT"][0] + 3.8, mpu.absanchors["p_INT"][1] - 1.0))
      .label("XDA, XCL, AD0, INT y DRDY sin conectar\n(AD0 suelto = dirección 0x68)", fontsize=8, color=GRIS))

# ── TDS: GPIO34 → A ─────────────────────────────────────────────────────────
pa, pt = esp.absanchors["adc"], tds.absanchors["a"]
x_t = xe + 1.0
d.add(elm.Line().at(pa).to((x_t, pa[1])))
d.add(elm.Line().at((x_t, pa[1])).to((x_t, pt[1])))
d.add(elm.Line().at((x_t, pt[1])).to(pt).label("señal analógica del TDS", fontsize=8, ofst=0.08))

# ── Lado izquierdo: USB, 3V3, GND, luz ──────────────────────────────────────
pu = esp.absanchors["usb"]
d.add(elm.Line().at(pu).left(2.0).label("5 V", fontsize=9, color=ROJO))
d.add(elm.Ic(pins=[elm.IcPin(name="", side="right", anchorname="u")], size=(3.6, 1.6), leadlen=0.1,
             label="Laptop (hoy)\nbatería de la boya\n(pendiente)", lblsize=10).right().anchor("u").at(d.here))

p33 = esp.absanchors["v33"]
d.add(elm.Line().at(p33).left(1.2).color(ROJO))
d.add(elm.Tag().left().label("+3V3", fontsize=9).color(ROJO))
d.add(elm.Label().at((p33[0] - 2.4, p33[1] - 0.55)).label("del regulador de la DevKit", fontsize=8, color=GRIS))
pg = esp.absanchors["gnd"]
d.add(elm.Line().at(pg).left(1.2))
d.add(elm.Ground())

p2 = esp.absanchors["g2"]
d.add(elm.Resistor().at(p2).left(2.2).label("en la DevKit", fontsize=8, loc="bottom"))
d.add(elm.LED().left(2.0).reverse().color(AZUL).label("LED azul", fontsize=8, loc="bottom"))
d.add(elm.Line().left(0.6))
d.add(elm.Ground())
d.add(elm.Label().at((p2[0] - 3.2, p2[1] + 0.75)).label("luz: hoy el LED de la placa; después MOSFET + LED de potencia", fontsize=8, color=GRIS))

# ── Notas ───────────────────────────────────────────────────────────────────
notas = ["Ductobot — electrónica de la boya",
         "",
         "• Los 3 módulos van al 3V3 y GND de la DevKit (tierra común).",
         "• Los módulos traen sus pull-up de I2C: SDA y SCL en 1 en reposo.",
         "  Si el log de arranque dice SDA o SCL = 0, hay un cable a GND.",
         "• El módulo \"HMC5883L\" trae el chip QMC5883L (0x0D).",
         "• GPIO34 es solo entrada (ADC1); el ADC2 no sirve con ESP-NOW.",
         "• MPU y magnetómetro con su eje X al frente de la boya, Z arriba,",
         "  lejos de la batería y de imanes.",
         "• La antena del ESP32 va arriba de la línea de agua."]
d.add(elm.Label().at((pu[0] - 9.5, esp.absanchors["g2"][1] - 2.0)).label("\n".join(notas), halign="left", valign="top", fontsize=11))

if SALIDA.endswith(".png"):
    d.save(SALIDA, dpi=150)
else:
    d.save(SALIDA)
print("ok", SALIDA)
