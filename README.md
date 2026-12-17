# Corrector de Simulacros · UNI 2027-1 (IEN y examen ordinario)

Página web para corregir los simulacros de práctica (Examen 1 – Diagnóstico, Examen 2 – Simulacro final y Examen 3 – Nivel avanzado) a partir de la **hoja de respuestas escaneada**.

- Lectura óptica en el navegador (las imágenes no se suben a ningún servidor): detecta las 4 marcas de las esquinas, corrige giro, perspectiva, sombras y hoja de cabeza.
- Lee el código del alumno y las 60 respuestas; detecta **doble marca**, **marca tenue** y **borrones**.
- Calificación configurable (por defecto: correcta +10, incorrecta −2, en blanco 0, doble marca anulada con descuento) con el motivo de cada descuento.
- Umbral de lectura adaptativo: reconoce marcas hechas con lápiz claro (escaneo o foto de celular).
- **Validación del docente**: las lecturas dudosas (marca tenue, borrón, doble marca) se listan para «Validar» o «Contar» con un clic, y cualquier pregunta se puede «Aprobar» para sumarla como correcta.
- Resultado por curso y corrección pregunta por pregunta con la solución paso a paso (el filtro «Errores» las muestra desplegadas).
- Descargas en PDF: resultados del alumno, errores con su solución, nuevo examen con las preguntas falladas (con clave y soluciones al final), resultados del grupo y banco de preguntas ordenado de las casi fijas a las menos probables. También práctica en línea de los errores y exportación CSV.
- Las claves y soluciones están **cifradas** (AES-GCM); se requiere la clave del docente.

Hojas de respuestas para imprimir: [`hojas/`](hojas/). Imprimir en A4 al 100 % (sin "ajustar a página").

Material de práctica con preguntas originales; no es material oficial de la UNI.
