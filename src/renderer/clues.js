// Interprets text in the picture: which countries do signs, web addresses and dialling codes make more likely?
// Street names and house numbers are deliberately not looked up.

const WORDS = [
  ['German', ['DE', 'AT', 'CH', 'LI'], 'strasse gasse platz ausfahrt eingang ausgang apotheke backerei metzgerei rathaus bahnhof polizei feuerwehr verboten achtung offnungszeiten sparkasse einbahnstrasse umleitung kirche fleischerei'],
  ['Austrian German', ['AT'], 'trafik tabaktrafik fleischhauerei wiener osterreichische'],
  ['French', ['FR', 'BE', 'CH', 'CA', 'LU', 'MC'], 'rue avenue boulangerie pharmacie sortie mairie gendarmerie defense interdit tabac librairie ecole gare fromagerie coiffeur'],
  ['Spanish', ['ES', 'MX', 'AR', 'CO', 'CL', 'PE', 'EC', 'BO', 'UY', 'VE', 'CU', 'GT', 'CR', 'PA', 'DO', 'PY', 'HN', 'SV', 'NI'], 'calle avenida salida farmacia panaderia ayuntamiento prohibido abierto cerrado iglesia policia ferreteria carniceria tienda'],
  ['Portuguese', ['PT', 'BR'], 'rua saida farmacia padaria proibido aberto fechado igreja policia praca lanchonete drogaria pastelaria prefeitura'],
  ['Italian', ['IT', 'CH', 'SM', 'VA'], 'via piazza uscita farmacia panetteria vietato aperto chiuso chiesa carabinieri polizia tabacchi gelateria ristorante trattoria comune'],
  ['Dutch', ['NL', 'BE'], 'straat uitgang ingang apotheek bakkerij gemeente verboden politie kerk fietsen winkel slagerij'],
  ['Polish', ['PL'], 'ulica apteka wyjscie wejscie sklep piekarnia policja zakaz urzad kosciol szkola'],
  ['Czech', ['CZ'], 'ulice lekarna vychod vchod potraviny pekarstvi policie zakaz namesti kostel skola'],
  ['Hungarian', ['HU'], 'utca gyogyszertar kijarat bejarat rendorseg tilos etterem iskola templom varoshaza'],
  ['Turkish', ['TR', 'CY'], 'sokak caddesi eczane cikis giris polis belediyesi market lokantasi camii okulu'],
  ['Swedish', ['SE'], 'gatan apotek utgang ingang polisen kyrka skola systembolaget'],
  ['Danish or Norwegian', ['DK', 'NO'], 'gade vej apotek udgang indgang politi kirke skole utgang inngang'],
  ['Finnish', ['FI'], 'katu apteekki uloskaynti poliisi kirkko koulu ravintola'],
  ['Romanian', ['RO', 'MD'], 'strada farmacie iesire intrare politia primaria biserica scoala'],
  ['Indonesian or Malay', ['ID', 'MY'], 'jalan keluar masuk apotek polisi masjid sekolah warung dilarang'],
  ['Vietnamese', ['VN'], 'duong pho nha hang cua quan'],
  ['American English', ['US'], 'interstate sheriff drugstore zip'],
  ['British English', ['GB', 'IE'], 'offlicence chemist carpark motorway'],
].map(([name, codes, list]) => ({ name, codes, words: new Set(list.split(' ')) }));

export const plain = (s) => s.replace(/ß/g, 'ss').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** lines: [{ text }]. Returns { boost: { country: points }, city, found: [{ text, why }] }. */
export function readClues(lines, book) {
  const boost = {};
  const found = [];
  const cities = {};
  const add = (codes, points, text, why) => {
    for (const c of codes) boost[c] = (boost[c] ?? 0) + points;
    if (!found.some((f) => f.why === why)) found.push({ text, why });
  };
  const spoken = new Map();
  for (const { text, score = 1 } of lines) {
    // Grids and windows often look like 田 or 米 to the text recognition, so they do not count.
    const signs = score < 0.85 ? new Set() : new Set(text.match(/[\u3040-\u30ff\u4e00-\u9fff]/g)?.filter((c) => !'田区米回日口目品川三二一十王工士土'.includes(c)));
    if (signs.size > 1 && /[\u3040-\u30ff]{2}/.test(text)) add(['JP'], 4, text, 'Japanese letters');
    else if (signs.size > 1) {
      add(['CN', 'TW', 'HK', 'MO', 'JP', 'SG'], 2, text, 'Chinese characters');
      for (const [name, [city, code]] of Object.entries(book.cjk)) if (text.includes(name)) { add([code], 2, text, `names ${city}`); cities[city] = code; }
    }
    const web = score > 0.8 && /(?:www\.|https?:\/\/|@)[a-z0-9.-]{2,}\.(?:(?:co|com|org|gov|gv|ac)\.)?([a-z]{2})(?![a-z.])/i.exec(text.replace(/\s/g, ''));
    if (web && book.tld[web[1].toLowerCase()]) add([book.tld[web[1].toLowerCase()]], 4, text, `web address ending in .${web[1].toLowerCase()}`);
    const phone = /(?:\+|\b00)\s?(\d[\d\s()/-]{6,})/.exec(text);
    if (phone) {
      const digits = phone[1].replace(/\D/g, '');
      const code = [4, 3, 2, 1].map((n) => digits.slice(0, n)).find((p) => book.phone[p]);
      if (code) add(book.phone[code], 4, text, `phone code +${code}`);
    }
    const words = plain(text).replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
    for (let n = 3; n > 0; n--) for (let i = 0; i + n <= words.length; i++) {
      const name = words.slice(i, i + n).join(' ');
      if (Object.hasOwn(book.cities, name)) { const [city, code] = book.cities[name]; add([code], 1.5, text, `names ${city}`); cities[city] = code; }
      if (Object.hasOwn(book.lands, name)) add([book.lands[name]], 1, text, `names a country`);
    }
    for (const l of WORDS) for (const w of words) {
      const long = l.name === 'German' && /.{3,}(strasse|gasse|platz)$/.test(w);
      if (l.words.has(w) || long) { if (!spoken.has(l)) spoken.set(l, { words: new Set(), text }); spoken.get(l).words.add(w); }
    }
  }
  for (const [l, hit] of spoken) add(l.codes, Math.min(4, 1.5 + hit.words.size), hit.text, `${l.name} words`);
  // A single sign must not outvote the picture, but a clear bundle of signs may.
  for (const c of Object.keys(boost)) boost[c] = Math.min(7, boost[c]);
  const names = Object.keys(cities);
  return { boost, found, city: names.length === 1 ? { name: names[0], code: cities[names[0]] } : null };
}
