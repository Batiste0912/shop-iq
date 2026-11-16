export interface ParsedSaleRecord {
  date: string;
  day_of_week: number;
  product_name: string;
  quantity: number;
  revenue: number;
}

export function parseSalesCSV(csvContent: string): ParsedSaleRecord[] {
  const lines = csvContent.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('Le fichier CSV est vide ou ne contient aucune ligne de données');
  }

  const headerLine = lines[0].toLowerCase();
  const headers = headerLine.split(',').map(h => h.trim());

  // Check required headers: date, produit (ou product), quantite (ou quantity), total (ou revenue)
  const dateIdx = headers.findIndex(h => h === 'date');
  const prodIdx = headers.findIndex(h => h === 'produit' || h === 'product');
  const qtyIdx = headers.findIndex(h => h === 'quantite' || h === 'quantity' || h === 'qty');
  const totalIdx = headers.findIndex(h => h === 'total' || h === 'revenue' || h === 'montant');

  if (dateIdx === -1 || prodIdx === -1 || qtyIdx === -1 || totalIdx === -1) {
    throw new Error('Colonnes CSV invalides. Colonnes attendues : date, produit, quantite, total');
  }

  const records: ParsedSaleRecord[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map(c => c.trim());
    if (cols.length < 4) continue;

    const dateStr = cols[dateIdx];
    const productName = cols[prodIdx];
    const qty = parseInt(cols[qtyIdx], 10);
    const total = parseFloat(cols[totalIdx]);

    if (isNaN(qty) || isNaN(total)) continue;

    const parts = dateStr.split('-').map(Number);
    const dayOfWeek = parts.length === 3 
      ? new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0).getDay() 
      : 6;

    records.push({
      date: dateStr,
      day_of_week: dayOfWeek,
      product_name: productName,
      quantity: qty,
      revenue: total
    });
  }

  return records;
}
