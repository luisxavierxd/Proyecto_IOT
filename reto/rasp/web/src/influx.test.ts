import { describe, expect, it } from "vitest";
import {
  fluxString,
  fluxTime,
  InfluxError,
  parseAnnotatedCsv,
  parseTime,
  splitCsv,
} from "./influx";

// Respuesta de InfluxDB 2.7 a un pivot de telemetria (recortada): dos tablas con el mismo esquema
// separadas por línea en blanco, y una tercera con otro esquema (eventos, con el tag boton).
const CSV = [
  "#datatype,string,long,dateTime:RFC3339,double,double,double,long",
  "#group,false,false,false,false,false,false,false",
  "#default,_result,,,,,,",
  ",result,table,_time,distancia_m,rumbo_deg,tds_ppm,seq",
  ",,0,2026-10-18T17:56:03.2Z,1.25,245,412,42",
  ",,0,2026-10-18T17:56:03.700000123Z,1.4,246,418,43",
  "",
  "#datatype,string,long,dateTime:RFC3339,double,double,double,long",
  "#group,false,false,false,false,false,false,false",
  "#default,_result,,,,,,",
  ",result,table,_time,distancia_m,rumbo_deg,tds_ppm,seq",
  ",,1,2026-10-18T17:57:00Z,2.1,250,,44",
  "",
  "#datatype,string,long,dateTime:RFC3339,string,long",
  "#group,false,false,false,true,false",
  "#default,_result,,,,",
  ",result,table,_time,boton,activo",
  ',,0,2026-10-18T17:58:00Z,"captura, 2",1',
  "",
].join("\n");

describe("CSV anotado", () => {
  it("convierte cada tabla según su #datatype y omite result/table", () => {
    const rows = parseAnnotatedCsv(CSV);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({
      _time: Date.parse("2026-10-18T17:56:03.200Z"),
      distancia_m: 1.25,
      rumbo_deg: 245,
      tds_ppm: 412,
      seq: 42,
    });
    // nanosegundos: se conserva la fracción de milisegundo
    expect(rows[1]._time).toBeCloseTo(Date.parse("2026-10-18T17:56:03.700Z") + 0.000123, 6);
    // celda vacía → null (campo ausente en esa fila)
    expect(rows[2].tds_ppm).toBeNull();
    // otro esquema, con comillas y coma dentro del valor
    expect(rows[3]).toEqual({
      _time: Date.parse("2026-10-18T17:58:00Z"),
      boton: "captura, 2",
      activo: 1,
    });
  });

  it("respuesta vacía → sin filas", () => {
    expect(parseAnnotatedCsv("")).toEqual([]);
    expect(parseAnnotatedCsv("\r\n")).toEqual([]);
  });

  it("usa #default cuando la celda viene vacía", () => {
    const rows = parseAnnotatedCsv(
      [
        "#datatype,string,long,string,double",
        "#group,false,false,true,false",
        "#default,_result,,ductobot,",
        ",result,table,equipo,v",
        ",,0,,1.5",
      ].join("\n"),
    );
    expect(rows).toEqual([{ equipo: "ductobot", v: 1.5 }]);
  });

  it("un bloque de error se convierte en excepción", () => {
    const err = [
      "#datatype,string,string",
      "#group,true,true",
      "#default,,",
      ",error,reference",
      ',"type error: undefined identifier foo",',
    ].join("\n");
    expect(() => parseAnnotatedCsv(err)).toThrow(InfluxError);
    expect(() => parseAnnotatedCsv(err)).toThrow(/undefined identifier/);
  });

  it("separa campos con comillas escapadas y saltos dentro de comillas", () => {
    expect(splitCsv('a,"b ""c""",d\n"x\ny",z')).toEqual([
      ["a", 'b "c"', "d"],
      ["x\ny", "z"],
    ]);
  });

  it("fechas RFC3339 con y sin fracción", () => {
    expect(parseTime("2026-10-05T18:00:00Z")).toBe(
      Date.UTC(2026, 9, 5, 18, 0, 0),
    );
    expect(parseTime("2026-10-05T18:00:00.5Z")).toBe(
      Date.UTC(2026, 9, 5, 18, 0, 0, 500),
    );
    expect(parseTime("nada")).toBeNaN();
  });
});

describe("literales de Flux", () => {
  it("escapa comillas, diagonales e interpolación", () => {
    expect(fluxString('corrida "1"')).toBe('"corrida \\"1\\""');
    expect(fluxString("a\\b")).toBe('"a\\\\b"');
    expect(fluxString("${x}")).toBe('"\\${x}"');
  });
  it("tiempo en RFC3339 con milisegundos", () => {
    expect(fluxTime(Date.UTC(2026, 9, 5, 18, 0, 0, 250.9))).toBe(
      "2026-10-05T18:00:00.250Z",
    );
  });
});
