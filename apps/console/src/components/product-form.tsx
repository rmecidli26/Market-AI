'use client';
import { useRef, useState } from 'react';
import { Barcode } from './barcode';
import { Icon } from './icons';
import { ProductImage, resizeImage } from './product-image';
import { api, errorText } from '@/lib/api';
import { useSession } from './session';
import { Field, Modal, toast } from './ui';

const money = (q: number | string | null | undefined) =>
  q === null || q === undefined || q === '' ? '' : (Number(q) / 100).toFixed(2);

/** Create or edit a product (variant) with its group, brand, category and barcodes. */
export function ProductForm({
  initial,
  meta,
  onClose,
  onSaved,
}: {
  initial?: any;
  meta: any;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { t } = useSession();
  const v = initial?.variant;
  const [f, setF] = useState({
    groupCode: v?.group_code ?? '',
    groupName: v?.group_name ?? '',
    brand: v?.brand ?? '',
    category: v?.category ?? '',
    productName: v?.product_name ?? '',
    fullName: v?.full_name ?? '',
    variant: v?.variant ?? '',
    sku: v?.sku ?? '',
    barcodes: (initial?.barcodes ?? []).map((b: any) => b.barcode).join(', '),
    sizeValue: v?.size_value ?? '',
    sizeUnit: v?.size_unit ?? '',
    purchasePrice: money(v?.purchase_price),
    costPrice: money(v?.cost_price),
    sellingPrice: money(v?.selling_price),
    shelfLifeDays: v?.shelf_life_days ?? '',
    imageUrl: v?.image_url ?? '',
    status: v?.status ?? 'active',
  });
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      setF((x) => ({ ...x, imageUrl: '' }));
      const data = await resizeImage(file);
      setF((x) => ({ ...x, imageUrl: data }));
    } catch (e) {
      setErr(errorText(e));
    }
  };
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>('/catalog/variants', {
        body: {
          ...f,
          groupName: f.groupName || undefined,
          barcodes: f.barcodes.split(/[,\s]+/).filter(Boolean),
          sizeValue: f.sizeValue === '' ? null : Number(f.sizeValue),
          sizeUnit: f.sizeUnit || null,
          shelfLifeDays: f.shelfLifeDays === '' ? null : Number(f.shelfLifeDays),
          // '' removes a stored picture; unchanged value is sent again
          imageUrl: f.imageUrl ? f.imageUrl : v?.image_url ? '' : null,
          variant: f.variant || null,
          brand: f.brand || null,
          category: f.category || null,
          fullName: f.fullName || f.productName,
          purchasePrice: f.purchasePrice || '0',
          costPrice: f.costPrice || f.purchasePrice || '0',
        },
      });
      toast(t('c.saved'));
      onSaved(r.id);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={v ? `${t('c.edit')}: ${v.full_name}` : t('p.new')} onClose={onClose} wide>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), save())}>
        {err && <div className="notice bad">{err}</div>}
        <div
          className="imgdrop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => (e.preventDefault(), pick(e.dataTransfer.files[0]))}
        >
          <ProductImage
            name={f.fullName || f.productName || 'product'}
            url={f.imageUrl || null}
            size="lg"
          />
          <div className="stack" style={{ flex: 1, minWidth: 0 }}>
            <b>{t('p.photo')}</b>
            <div className="row">
              <button
                type="button"
                className="btn sm primary"
                onClick={() => fileRef.current?.click()}
              >
                <Icon name="image" size={15} /> {t('p.upload')}
              </button>
              {f.imageUrl && (
                <button
                  type="button"
                  className="btn sm danger"
                  onClick={() => setF({ ...f, imageUrl: '' })}
                >
                  {t('p.removePhoto')}
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => pick(e.target.files?.[0])}
              />
            </div>
            <span className="small faint">{t('p.photoHint')}</span>
            <input
              type="url"
              placeholder={t('p.orUrl')}
              value={f.imageUrl.startsWith('data:') ? '' : f.imageUrl}
              onChange={set('imageUrl')}
            />
          </div>
          <div className="stack" style={{ alignItems: 'center' }}>
            {f.barcodes
              .split(/[,\s]+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((b: string) => (
                <Barcode key={b} value={b} height={40} />
              ))}
          </div>
        </div>
        <div className="form-grid">
          <Field label={t('p.groupCode')} hint="COCA-COLA, FINAL…">
            <input
              list="groups"
              value={f.groupCode}
              onChange={(e) => setF({ ...f, groupCode: e.target.value.toUpperCase() })}
              required
            />
            <datalist id="groups">
              {meta?.groups.map((g: any) => (
                <option key={g.id} value={g.code}>
                  {g.name}
                </option>
              ))}
            </datalist>
          </Field>
          <Field label={t('p.groupName')}>
            <input value={f.groupName} onChange={set('groupName')} />
          </Field>
          <Field label={t('p.brand')}>
            <input list="brands" value={f.brand} onChange={set('brand')} />
            <datalist id="brands">
              {meta?.brands.map((b: any) => (
                <option key={b.id} value={b.name} />
              ))}
            </datalist>
          </Field>
          <Field label={t('p.category')}>
            <input list="cats" value={f.category} onChange={set('category')} />
            <datalist id="cats">
              {meta?.categories.map((c: any) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </Field>
          <Field label={t('p.productName')}>
            <input value={f.productName} onChange={set('productName')} required />
          </Field>
          <Field label={t('p.variant')}>
            <input value={f.variant} onChange={set('variant')} />
          </Field>
          <Field label={t('p.fullName')} full>
            <input value={f.fullName} onChange={set('fullName')} placeholder={f.productName} />
          </Field>
          <Field label={t('p.sku')}>
            <input value={f.sku} onChange={set('sku')} required disabled={!!v} />
          </Field>
          <Field label={t('p.barcodes')} hint={t('p.barcodeHelp')}>
            <input value={f.barcodes} onChange={set('barcodes')} className="mono" />
          </Field>
          <Field label={t('p.size')}>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input
                type="number"
                step="0.001"
                min="0"
                value={f.sizeValue}
                onChange={set('sizeValue')}
              />
              <select value={f.sizeUnit} onChange={set('sizeUnit')} style={{ width: 100 }}>
                <option value="">—</option>
                {['ml', 'l', 'g', 'kg', 'pcs'].map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </div>
          </Field>
          <Field label={t('p.shelf')}>
            <input type="number" min="1" value={f.shelfLifeDays} onChange={set('shelfLifeDays')} />
          </Field>
          <Field label={`${t('p.purchase')} (AZN)`}>
            <input inputMode="decimal" value={f.purchasePrice} onChange={set('purchasePrice')} />
          </Field>
          <Field label={`${t('p.cost')} (AZN)`}>
            <input inputMode="decimal" value={f.costPrice} onChange={set('costPrice')} />
          </Field>
          <Field label={`${t('p.selling')} (AZN)`}>
            <input
              inputMode="decimal"
              value={f.sellingPrice}
              onChange={set('sellingPrice')}
              required
            />
          </Field>
          <Field label={t('c.status')}>
            <select value={f.status} onChange={set('status')}>
              <option value="active">{t('s.active')}</option>
              <option value="inactive">{t('s.inactive')}</option>
            </select>
          </Field>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            {t('c.cancel')}
          </button>
          <button className="btn primary" disabled={busy}>
            {t('c.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
