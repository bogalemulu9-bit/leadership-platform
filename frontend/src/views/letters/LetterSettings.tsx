import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import type { SignerProfile } from '../../models/types';
import { openFetchedUrl } from '../../services/open';
import { useTheme } from '../../theme/theme';
import { AuthImage } from '../../components/AuthImage';
import { Banner, Button, Card, Chips, Field, Loading, MoreDetails, Screen, Segmented, Txt, formErrors, useFormState, useToast } from '../../components/index';

type Kind = 'signature' | 'stamp' | 'letterhead';

const FORMATS = [
  { value: '{PREFIX}/{SEQ}/{YEAR}', label: 'Prefix / number / year' },
  { value: '{PREFIX}/{SEQ}/{EYEAR}', label: 'Prefix / number / Ethiopian year' },
  { value: '{PREFIX}/{SEQ}', label: 'Prefix / number' },
];

const TOPS = [
  { value: '110', label: 'Small' },
  { value: '150', label: 'Medium' },
  { value: '190', label: 'Large' },
];

/** Upload a picture. Signature and stamp: the app removes the paper and keeps the ink. */
async function sendImage(kind: Kind, asset: ImagePicker.ImagePickerAsset) {
  const form = new FormData();
  const name = asset.fileName ?? (asset.mimeType === 'image/png' ? `${kind}.png` : `${kind}.jpg`);
  if (typeof document !== 'undefined') {
    const blob = await (await fetch(asset.uri)).blob();
    form.append('file', blob, name);
  } else {
    form.append('file', { uri: asset.uri, name, type: asset.mimeType ?? 'image/jpeg' } as any);
  }
  return api<{ data: SignerProfile }>(`/letters/profile/images/${kind}`, { form });
}

function ImageCard({
  kind,
  title,
  hint,
  profile,
  onChanged,
}: {
  kind: Kind;
  title: string;
  hint: string;
  profile: SignerProfile;
  onChanged: (p: SignerProfile) => void;
}) {
  const t = useTheme();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const has = kind === 'signature' ? profile.hasSignature : kind === 'stamp' ? profile.hasStamp : profile.hasLetterhead;
  const version = profile.imageVersions[kind];

  const pick = async (camera: boolean) => {
    const opts: ImagePicker.ImagePickerOptions = { quality: 0.85, mediaTypes: ['images'], allowsEditing: kind !== 'letterhead' };
    const res = camera
      ? await ImagePicker.launchCameraAsync(opts).catch(() => ImagePicker.launchImageLibraryAsync(opts))
      : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets[0]) return;
    setBusy(true);
    try {
      const r = await sendImage(kind, res.assets[0]);
      onChanged(r.data);
      toast(kind === 'letterhead' ? 'Letterhead saved' : `${title} saved. Paper removed.`);
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      onChanged((await api<{ data: SignerProfile }>(`/letters/profile/images/${kind}`, { method: 'DELETE' })).data);
    } catch (e: any) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: 10 }}>
      <Txt v="h3">{title}</Txt>
      <Txt v="muted">{hint}</Txt>
      {has && version ? (
        <View style={{ backgroundColor: '#FFFFFF', borderRadius: 10, borderWidth: 1, borderColor: t.c.border, padding: 10, alignItems: 'center' }}>
          <AuthImage
            path={`/letters/profile/images/${kind}?v=${version}`}
            style={{ width: '100%', height: kind === 'letterhead' ? 220 : kind === 'stamp' ? 130 : 90 }}
            label={title}
          />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Button title={has ? 'Retake' : 'Take photo'} icon="camera-outline" variant="secondary" small onPress={() => pick(true)} loading={busy} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Choose" icon="images-outline" variant="secondary" small onPress={() => pick(false)} disabled={busy} />
        </View>
      </View>
      {has ? <Button title="Remove" variant="ghost" small onPress={remove} disabled={busy} /> : null}
    </Card>
  );
}

export function LetterSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['letterProfile'], queryFn: () => api<{ data: SignerProfile }>('/letters/profile').then((r) => r.data) });
  const [p, setP] = useState<SignerProfile | null>(null);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [titleAm, setTitleAm] = useState('');
  const [prefix, setPrefix] = useState('');
  const [format, setFormat] = useState(FORMATS[0].value);
  const [nextNumber, setNextNumber] = useState('');
  const [closingEn, setClosingEn] = useState('');
  const [closingAm, setClosingAm] = useState('');
  const [top, setTop] = useState('150');
  const [busy, setBusy] = useState(false);
  const [sampleLang, setSampleLang] = useState<'en' | 'am'>('en');
  const { err, setErr, bind } = useFormState();

  useEffect(() => {
    if (!q.data || p) return;
    const d = q.data;
    setP(d);
    setName(d.nameOnLetter ?? '');
    setTitle(d.titleOnLetter ?? '');
    setTitleAm(d.titleOnLetterAm ?? '');
    setPrefix(d.memoPrefix);
    setFormat(d.memoFormat);
    setClosingEn(d.closingEn);
    setClosingAm(d.closingAm);
    setTop(String(d.letterheadTop));
  }, [q.data, p]);

  if (!p) return <Loading />;
  const changed = (np: SignerProfile) => {
    setP(np);
    qc.setQueryData(['letterProfile'], np);
    qc.invalidateQueries({ queryKey: ['letter'] });
  };

  const save = async () => {
    setBusy(true);
    try {
      const n = nextNumber.trim() ? Number(nextNumber) : undefined;
      if (n !== undefined && (!Number.isInteger(n) || n < 1)) {
        setErr({ banner: '', fields: { nextNumber: 'Use a whole number, 1 or more' } });
        return;
      }
      const r = await api<{ data: SignerProfile }>('/letters/profile', {
        method: 'PUT',
        body: {
          nameOnLetter: name.trim() || null,
          titleOnLetter: title.trim() || null,
          titleOnLetterAm: titleAm.trim() || null,
          memoPrefix: prefix.trim(),
          memoFormat: format,
          closingEn: closingEn.trim() || 'Yours sincerely,',
          closingAm: closingAm.trim() || 'ከሰላምታ ጋር',
          letterheadTop: Number(top),
          ...(n ? { nextNumber: n } : {}),
        },
      });
      changed(r.data);
      setNextNumber('');
      toast('Letter settings saved');
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(false);
    }
  };

  const sample = async () => {
    try {
      await openFetchedUrl(async () => `${(await api<{ data: { url: string } }>('/letters/profile/sample-link', { body: {} })).data.url}?lang=${sampleLang}`);
    } catch (e: any) {
      toast(e.message);
    }
  };

  return (
    <Screen footer={<Button title="Save" onPress={save} loading={busy} />}>
      <Banner text={err?.banner} />
      <Txt v="muted">Only you can see your signature and stamp. Every signature asks for your PIN.</Txt>
      <ImageCard
        kind="signature"
        title="Signature"
        hint="Sign with a dark pen on plain white paper, then take a clear photo. The app removes the paper and keeps the ink."
        profile={p}
        onChanged={changed}
      />
      <ImageCard kind="stamp" title="Stamp" hint="Stamp once on white paper and take a photo straight from above. Optional." profile={p} onChanged={changed} />

      <Card style={{ gap: 12 }}>
        <Txt v="h3">Name and title on letters</Txt>
        <Field label="Name" value={name} onChangeText={setName} optional placeholder={p.defaults.name} autoCapitalize="words" />
        <Field label="Title" value={title} onChangeText={setTitle} optional placeholder={p.defaults.title} />
        <Field label="Title in Amharic" value={titleAm} onChangeText={setTitleAm} optional placeholder="ለምሳሌ፡ የደቡብ ሪጅን ዳይሬክተር" />
      </Card>

      <Card style={{ gap: 12 }}>
        <Txt v="h3">Memo numbers</Txt>
        <Txt v="muted">Each signed letter gets the next number. Numbers start again every year.</Txt>
        <Field
          label="Prefix"
          value={prefix}
          onChangeText={bind('memoPrefix', setPrefix)}
          optional
          autoCapitalize="characters"
          placeholder="For example: AB/SR"
          error={err?.fields.memoPrefix}
        />
        <Txt v="label">Format</Txt>
        <Chips value={format} onChange={setFormat} options={FORMATS} />
        <Txt>
          Next number: <Txt v="label">{p.nextMemoNumber}</Txt>
        </Txt>
        <MoreDetails label="Continue from a paper register">
          <Field
            label="Next number to use"
            value={nextNumber}
            onChangeText={bind('nextNumber', setNextNumber)}
            optional
            keyboardType="number-pad"
            hint="For example 41, if the last letter in your register was 40."
            error={err?.fields.nextNumber}
          />
        </MoreDetails>
      </Card>

      <MoreDetails label="Letterhead and closing words">
        <ImageCard
          kind="letterhead"
          title="Letterhead"
          hint="Optional. A photo or scan of your printed letterhead paper (full A4 page). Without it, letters use the bank logo and colours."
          profile={p}
          onChanged={changed}
        />
        {p.hasLetterhead ? (
          <View style={{ gap: 8 }}>
            <Txt v="label">Space for the letterhead at the top</Txt>
            <Chips value={top} onChange={setTop} options={TOPS} />
          </View>
        ) : null}
        <Field label="Closing in English" value={closingEn} onChangeText={setClosingEn} optional />
        <Field label="Closing in Amharic" value={closingAm} onChangeText={setClosingAm} optional />
      </MoreDetails>

      <Card style={{ gap: 10 }}>
        <Txt v="h3">Check how it looks</Txt>
        <Segmented
          value={sampleLang}
          onChange={setSampleLang}
          options={[
            { value: 'en', label: 'English' },
            { value: 'am', label: 'አማርኛ' },
          ]}
        />
        <Button title="Open a sample letter" icon="document-outline" variant="secondary" onPress={sample} />
        <Txt v="small">Save first if you changed anything above.</Txt>
      </Card>
    </Screen>
  );
}
