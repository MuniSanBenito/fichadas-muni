import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clasificarLecturaGps,
  debeAdoptarLectura,
  esMejorLectura,
  esPrecisionUsable,
  lecturaGpsResuelta,
} from "./gpsConfig.ts";

const PARQUE = "Parque Ambiental Municipal";

describe("clasificarLecturaGps", () => {
  it("trata un punto de red a 39 km como lectura imprecisa", () => {
    const resultado = clasificarLecturaGps({
      distanciaMetros: 39257,
      accuracyMetros: 20000,
      radioMetros: 300,
      nombre: PARQUE,
    });

    assert.equal(resultado.clasificacion, "imprecisa");
    assert.match(resultado.mensaje, /±20000m/);
    assert.equal(resultado.mensaje.includes("39257"), false);
  });

  it("marca fuera de rango cuando el GPS ya afinó y sigue lejos", () => {
    const resultado = clasificarLecturaGps({
      distanciaMetros: 39257,
      accuracyMetros: 40,
      radioMetros: 300,
      nombre: PARQUE,
    });

    assert.equal(resultado.clasificacion, "fuera");
    assert.equal(
      resultado.mensaje,
      "⚠️ Estás a 39257m de Parque Ambiental Municipal. Debes estar dentro de 300m para fichar.",
    );
  });

  it("marca válida una lectura precisa dentro del radio", () => {
    const resultado = clasificarLecturaGps({
      distanciaMetros: 80,
      accuracyMetros: 40,
      radioMetros: 300,
      nombre: PARQUE,
    });

    assert.equal(resultado.clasificacion, "valida");
    assert.equal(resultado.mensaje, "✓ Ubicación válida: Parque Ambiental Municipal (80m)");
  });

  it("sin accuracy conserva el criterio por distancia", () => {
    const lejos = clasificarLecturaGps({
      distanciaMetros: 39257,
      accuracyMetros: null,
      radioMetros: 300,
      nombre: PARQUE,
    });
    const cerca = clasificarLecturaGps({
      distanciaMetros: 50,
      accuracyMetros: undefined,
      radioMetros: 300,
      nombre: PARQUE,
    });

    assert.equal(lejos.clasificacion, "fuera");
    assert.equal(cerca.clasificacion, "valida");
  });

  it("no da por válida una lectura grosera aunque el punto caiga adentro", () => {
    const resultado = clasificarLecturaGps({
      distanciaMetros: 50,
      accuracyMetros: 800,
      radioMetros: 300,
      nombre: PARQUE,
    });

    assert.equal(resultado.clasificacion, "imprecisa");
  });

  it("no afirma que está afuera si el error es del mismo orden que la distancia", () => {
    const dudosa = clasificarLecturaGps({
      distanciaMetros: 350,
      accuracyMetros: 200,
      radioMetros: 300,
      nombre: PARQUE,
    });
    const lejosDeVerdad = clasificarLecturaGps({
      distanciaMetros: 2000,
      accuracyMetros: 200,
      radioMetros: 300,
      nombre: PARQUE,
    });

    assert.equal(dudosa.clasificacion, "imprecisa");
    assert.equal(lejosDeVerdad.clasificacion, "fuera");
  });
});

describe("esMejorLectura", () => {
  it("se queda con la lectura de menor error", () => {
    assert.equal(esMejorLectura({ accuracy: 40 }, null), true);
    assert.equal(esMejorLectura({ accuracy: 40 }, { accuracy: 20000 }), true);
    assert.equal(esMejorLectura({ accuracy: 20000 }, { accuracy: 40 }), false);
    assert.equal(esMejorLectura({ accuracy: null }, { accuracy: 40 }), false);
    assert.equal(esMejorLectura({ accuracy: 40 }, { accuracy: null }), true);
  });
});

describe("esPrecisionUsable", () => {
  it("acepta hasta 300 m y rechaza una lectura de red", () => {
    assert.equal(esPrecisionUsable(300), true);
    assert.equal(esPrecisionUsable(301), false);
    assert.equal(esPrecisionUsable(null), false);
  });
});

const AFUERA = { lat: -31.78, lng: -60.4, accuracy: 15 };
const ADENTRO = { lat: -31.7804, lng: -60.4004, accuracy: 40 };

describe("debeAdoptarLectura", () => {
  it("en un refresco manual reemplaza el fix anterior si el punto se movió", () => {
    assert.equal(
      debeAdoptarLectura(ADENTRO, AFUERA, { refrescoManual: true }),
      true,
    );
  });

  it("en un refresco manual no deja que un punto de red pise un fix fino", () => {
    assert.equal(
      debeAdoptarLectura(
        { ...AFUERA, accuracy: 20000 },
        AFUERA,
        { refrescoManual: true },
      ),
      false,
    );
  });

  it("en un refresco manual ignora la reentrega del mismo punto", () => {
    assert.equal(
      debeAdoptarLectura(
        { ...AFUERA, accuracy: 40 },
        AFUERA,
        { refrescoManual: true },
      ),
      false,
    );
  });

  it("en un refresco manual acepta el mismo lugar si la precisión mejora", () => {
    assert.equal(
      debeAdoptarLectura(
        { ...AFUERA, accuracy: 8 },
        AFUERA,
        { refrescoManual: true },
      ),
      true,
    );
  });

  it("sin refresco manual sigue quedándose con la de menor error", () => {
    assert.equal(debeAdoptarLectura(ADENTRO, AFUERA), false);
    assert.equal(
      debeAdoptarLectura({ ...AFUERA, accuracy: 8 }, AFUERA),
      true,
    );
  });
});

describe("lecturaGpsResuelta", () => {
  it("no da por resuelta una lectura usable que la clasificación sigue llamando imprecisa", () => {
    assert.equal(esPrecisionUsable(200), true);
    assert.equal(
      lecturaGpsResuelta({
        distanciaMetros: 350,
        accuracyMetros: 200,
        radioMetros: 300,
        nombre: PARQUE,
      }),
      false,
    );
  });

  it("da por resuelto un fix fino, esté adentro o afuera de verdad", () => {
    assert.equal(
      lecturaGpsResuelta({
        distanciaMetros: 80,
        accuracyMetros: 40,
        radioMetros: 300,
        nombre: PARQUE,
      }),
      true,
    );
    assert.equal(
      lecturaGpsResuelta({
        distanciaMetros: 39257,
        accuracyMetros: 40,
        radioMetros: 300,
        nombre: PARQUE,
      }),
      true,
    );
  });

  it("no da por resuelta una lectura grosera aunque el punto caiga adentro", () => {
    assert.equal(
      lecturaGpsResuelta({
        distanciaMetros: 50,
        accuracyMetros: 800,
        radioMetros: 300,
        nombre: PARQUE,
      }),
      false,
    );
  });
});
