/**
 * El runtime del edge corre en UTC: sin fijar la zona, una observación de las 03:00Z se
 * muestra con la fecha del día siguiente al que fue en México (CR PR #7, H7). La usan los
 * formateadores compartidos de `intl.ts` (CR PR #7 ronda final, H3; #81).
 */
export const TZ = "America/Mexico_City";
