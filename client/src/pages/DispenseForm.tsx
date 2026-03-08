import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { Product } from '../types';
import { n } from '../utils/num';

interface DispenseItemForm {
  productId: string;
  productName: string;
  qtyRequested: number;
  qtyFulfilled: number;
  dosageInstructions: string;
  lockedPrice: number;   // shop / retail price
  schemePrice: number;   // amount scheme covers (0 = no scheme)
}

export default function DispenseForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { config } = useAuthStore();
  const isEdit = !!id;

  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [patientId, setPatientId] = useState('');
  const [prescriberName, setPrescriberName] = useState('');
  const [schemeName, setSchemeName] = useState('');
  const [schemeMemberNo, setSchemeMemberNo] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<DispenseItemForm[]>([]);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isEdit) {
      api.get(`/dispense/${id}`).then(({ data }) => {
        setPatientName(data.patientName);
        setPatientPhone(data.patientPhone || '');
        setPatientAge(data.patientAge?.toString() || '');
        setPatientId(data.patientId || '');
        setPrescriberName(data.prescriberName || '');
        setSchemeName(data.schemeName || '');
        setSchemeMemberNo(data.schemeMemberNo || '');
        setNotes(data.notes || '');
        setItems(
          data.items.map((i: any) => ({
            productId: i.productId,
            productName: i.product.name,
            qtyRequested: i.qtyRequested,
            qtyFulfilled: i.qtyFulfilled,
            dosageInstructions: i.dosageInstructions || '',
            lockedPrice: n(i.lockedPrice),
            schemePrice: n(i.schemePrice ?? 0),
          }))
        );
      });
    }
  }, [id]);

  useEffect(() => {
    if (!search) { setSearchResults([]); return; }
    const timer = setTimeout(async () => {
      const { data } = await api.get('/products', { params: { search, limit: 10 } });
      setSearchResults(data.data);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const addProduct = (product: Product) => {
    if (items.find((i) => i.productId === product.id)) {
      return toast.error('Product already added');
    }
    setItems([
      ...items,
      {
        productId: product.id,
        productName: product.name,
        qtyRequested: 1,
        qtyFulfilled: 0,
        dosageInstructions: '',
        lockedPrice: n(product.effectivePrice),
        schemePrice: 0,
      },
    ]);
    setSearch('');
    setSearchResults([]);
  };

  const updateItem = (idx: number, field: string, value: any) => {
    setItems(items.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));
  };

  const removeItem = (idx: number) => {
    setItems(items.filter((_, i) => i !== idx));
  };

  const handleSave = async (sendToOtc: boolean) => {
    if (!patientName.trim()) return toast.error('Patient name is required');
    if (items.length === 0) return toast.error('Add at least one product');

    for (const item of items) {
      if (item.schemePrice > item.lockedPrice) {
        return toast.error(`Scheme price cannot exceed shop price for ${item.productName}`);
      }
    }

    setSaving(true);
    try {
      const payload = {
        patientName: patientName.trim(),
        patientPhone: patientPhone || null,
        patientAge: patientAge ? parseInt(patientAge) : null,
        patientId: patientId || null,
        prescriberName: prescriberName || null,
        schemeName: schemeName || null,
        schemeMemberNo: schemeMemberNo || null,
        notes: notes || null,
        sendToOtc,
        items: items.map((i) => ({
          productId: i.productId,
          qtyRequested: i.qtyRequested,
          qtyFulfilled: i.qtyFulfilled,
          dosageInstructions: i.dosageInstructions || null,
          lockedPrice: i.lockedPrice,
          schemePrice: i.schemePrice,
        })),
      };

      if (isEdit) {
        await api.put(`/dispense/${id}`, payload);
        if (sendToOtc) await api.post(`/dispense/${id}/send`);
        toast.success(sendToOtc ? 'Sent to OTC' : 'Order updated');
      } else {
        await api.post('/dispense', payload);
        toast.success(sendToOtc ? 'Created and sent to OTC' : 'Draft saved');
      }

      navigate('/dispense');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const currency = config?.currency.symbol || '$';
  const hasScheme = schemeName.trim().length > 0;

  // Totals
  const shopTotal = items.reduce((s, i) => s + i.qtyRequested * i.lockedPrice, 0);
  const schemeTotal = items.reduce((s, i) => s + i.qtyRequested * i.schemePrice, 0);
  const patientTotal = shopTotal - schemeTotal;

  return (
    <div className="p-4 max-w-5xl mx-auto">
      <h1 className="text-2xl font-bold mb-4">{isEdit ? 'Edit' : 'New'} Dispense Order</h1>

      {/* Patient Info */}
      <div className="card mb-4">
        <h2 className="font-bold mb-3">Patient Information</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium mb-1">Patient Name *</label>
            <input value={patientName} onChange={(e) => setPatientName(e.target.value)} className="input" placeholder="Full name" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Phone</label>
            <input value={patientPhone} onChange={(e) => setPatientPhone(e.target.value)} className="input" placeholder="Phone number" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Age</label>
            <input type="number" value={patientAge} onChange={(e) => setPatientAge(e.target.value)} className="input" placeholder="Age" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">ID Number</label>
            <input value={patientId} onChange={(e) => setPatientId(e.target.value)} className="input" placeholder="National ID" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Prescriber / Doctor</label>
            <input value={prescriberName} onChange={(e) => setPrescriberName(e.target.value)} className="input" placeholder="Doctor name" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Notes</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" placeholder="Additional notes" />
          </div>
        </div>
      </div>

      {/* Medical Scheme */}
      <div className="card mb-4 border-blue-200 bg-blue-50">
        <h2 className="font-bold mb-3 text-blue-800">Medical Aid / Scheme (optional)</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium mb-1 text-blue-700">Scheme / Medical Aid Name</label>
            <input
              value={schemeName}
              onChange={(e) => setSchemeName(e.target.value)}
              className="input"
              placeholder="e.g. Discovery Health, Bonitas..."
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1 text-blue-700">Member / Card Number</label>
            <input
              value={schemeMemberNo}
              onChange={(e) => setSchemeMemberNo(e.target.value)}
              className="input"
              placeholder="Membership number"
            />
          </div>
        </div>
        {hasScheme && (
          <p className="text-xs text-blue-600 mt-2">
            Enter the scheme price per item below — this is what the scheme will be billed. The patient co-pay is the difference.
          </p>
        )}
      </div>

      {/* Product Search */}
      <div className="card mb-4">
        <h2 className="font-bold mb-3">Medications</h2>
        <div className="relative mb-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input"
            placeholder="Search medicine by name, SKU, or barcode..."
          />
          {searchResults.length > 0 && (
            <div className="absolute z-10 w-full mt-1 bg-white border rounded-lg shadow-lg max-h-60 overflow-auto">
              {searchResults.map((p) => (
                <button
                  key={p.id}
                  onClick={() => addProduct(p)}
                  className="w-full text-left px-3 py-2 hover:bg-gray-50 border-b last:border-b-0"
                >
                  <div className="flex justify-between">
                    <span className="font-medium text-sm">{p.name}</span>
                    <span className="text-sm font-bold">{currency}{n(p.effectivePrice).toFixed(2)}</span>
                  </div>
                  <div className="text-xs text-gray-500">
                    SKU: {p.sku} | Stock: {p.totalStock}
                    {p.isRestricted && <span className="text-red-600 ml-2">[Rx]</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Items Table */}
        {items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 text-xs text-gray-500">
                  <th className="text-left p-2">Product</th>
                  <th className="text-center p-2">Qty</th>
                  <th className="text-center p-2">Shop Price</th>
                  {hasScheme && <th className="text-center p-2 text-blue-600">Scheme Pays</th>}
                  {hasScheme && <th className="text-center p-2 text-green-600">Patient Pays</th>}
                  {hasScheme && <th className="text-center p-2 text-blue-600">% Covered</th>}
                  <th className="text-left p-2">Dosage Instructions</th>
                  <th className="text-center p-2">Total</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const itemScheme = item.schemePrice * item.qtyRequested;
                  const itemPatient = (item.lockedPrice - item.schemePrice) * item.qtyRequested;
                  const coverPct = item.lockedPrice > 0
                    ? ((item.schemePrice / item.lockedPrice) * 100).toFixed(0)
                    : '0';

                  return (
                    <tr key={idx} className="border-t">
                      <td className="p-2 font-medium">{item.productName}</td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={item.qtyRequested}
                          onChange={(e) => updateItem(idx, 'qtyRequested', parseInt(e.target.value) || 1)}
                          className="w-16 input text-center text-sm"
                          min={1}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={item.lockedPrice}
                          onChange={(e) => updateItem(idx, 'lockedPrice', parseFloat(e.target.value) || 0)}
                          className="w-24 input text-center text-sm"
                          step={0.01}
                        />
                      </td>
                      {hasScheme && (
                        <td className="p-2">
                          <input
                            type="number"
                            value={item.schemePrice}
                            onChange={(e) => updateItem(idx, 'schemePrice', parseFloat(e.target.value) || 0)}
                            className="w-24 input text-center text-sm border-blue-300 focus:ring-blue-300"
                            step={0.01}
                            min={0}
                            max={item.lockedPrice}
                            placeholder="0.00"
                          />
                        </td>
                      )}
                      {hasScheme && (
                        <td className="p-2 text-center text-green-700 font-medium text-sm">
                          {currency}{itemPatient.toFixed(2)}
                        </td>
                      )}
                      {hasScheme && (
                        <td className="p-2 text-center">
                          <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${
                            Number(coverPct) >= 80 ? 'bg-blue-100 text-blue-700' :
                            Number(coverPct) >= 50 ? 'bg-yellow-100 text-yellow-700' :
                            'bg-gray-100 text-gray-600'
                          }`}>
                            {coverPct}%
                          </span>
                        </td>
                      )}
                      <td className="p-2">
                        <input
                          value={item.dosageInstructions}
                          onChange={(e) => updateItem(idx, 'dosageInstructions', e.target.value)}
                          className="input text-sm"
                          placeholder="e.g., 1 tab 3x daily after meals"
                        />
                      </td>
                      <td className="p-2 text-right font-bold">
                        {currency}{(item.qtyRequested * item.lockedPrice).toFixed(2)}
                      </td>
                      <td className="p-2">
                        <button onClick={() => removeItem(idx)} className="text-red-500 hover:text-red-700">×</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 font-bold bg-gray-50">
                  <td colSpan={hasScheme ? 2 : 2} className="p-2 text-right text-xs text-gray-500">
                    {hasScheme ? `${schemeName}` : 'Total'}
                  </td>
                  <td className="p-2 text-right">{currency}{shopTotal.toFixed(2)}</td>
                  {hasScheme && <td className="p-2 text-right text-blue-700">{currency}{schemeTotal.toFixed(2)}</td>}
                  {hasScheme && <td className="p-2 text-right text-green-700">{currency}{patientTotal.toFixed(2)}</td>}
                  {hasScheme && (
                    <td className="p-2 text-center">
                      <span className="text-xs text-blue-600 font-medium">
                        {shopTotal > 0 ? ((schemeTotal / shopTotal) * 100).toFixed(0) : 0}% avg
                      </span>
                    </td>
                  )}
                  <td className="p-2"></td>
                  <td className="p-2 text-right">{currency}{shopTotal.toFixed(2)}</td>
                  <td></td>
                </tr>
                {hasScheme && (
                  <tr className="bg-blue-50">
                    <td colSpan={hasScheme ? 9 : 6} className="p-2">
                      <div className="flex gap-6 text-sm justify-end">
                        <span className="text-gray-600">Shop Total: <strong>{currency}{shopTotal.toFixed(2)}</strong></span>
                        <span className="text-blue-700">Scheme Billed: <strong>{currency}{schemeTotal.toFixed(2)}</strong></span>
                        <span className="text-green-700">Patient Co-Pay: <strong>{currency}{patientTotal.toFixed(2)}</strong></span>
                      </div>
                    </td>
                  </tr>
                )}
              </tfoot>
            </table>
          </div>
        )}

        {items.length === 0 && (
          <div className="text-center text-gray-400 py-4">Search and add medications above</div>
        )}
      </div>

      {/* Actions */}
      <div className="flex gap-3 justify-end">
        <button onClick={() => navigate('/dispense')} className="btn-secondary">
          Cancel
        </button>
        <button onClick={() => handleSave(false)} disabled={saving} className="btn-secondary">
          {saving ? 'Saving...' : 'Save as Draft'}
        </button>
        <button onClick={() => handleSave(true)} disabled={saving} className="btn-primary btn-lg">
          {saving ? 'Sending...' : 'Save & Send to OTC'}
        </button>
      </div>
    </div>
  );
}
