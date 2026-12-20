import { KB_KIND_LABELS, KB_KINDS, KB_STATUS_LABELS, type KbKind, type KbStatus } from '@blp/shared';
import React, { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../models/api';
import { translate, tx } from '../../i18n/index';
import { useTheme } from '../../theme/theme';
import { dateText } from '../../utils/dates';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  MoreDetails,
  Row,
  Screen,
  Section,
  Select,
  Sheet,
  Txt,
  formErrors,
  useFormState,
  useToast,
} from '../../components/index';

interface Summary {
  id: string;
  title: string;
  kind: KbKind;
  topic: string;
  topicId: string;
  status: KbStatus;
  author: string;
  excerpt: string;
  tags: string[];
  views: number;
  helpful: number;
  notHelpful: number;
  updatedAt: string;
  publishedAt: string | null;
}
interface Detail extends Summary {
  body: string;
  reviewedBy: string | null;
  reviewComment: string | null;
  myFeedback: boolean | null;
  related: Summary[];
  can: { edit: boolean; submit: boolean; review: boolean; archive: boolean; restore: boolean; delete: boolean; feedback: boolean };
}
interface Topic {
  id: string;
  name: string;
  description: string | null;
  articles: number;
}
const KIND_ICON: Record<KbKind, string> = { answer: 'help-circle-outline', guide: 'list-outline', lesson: 'bulb-outline' };
const refresh = (qc: ReturnType<typeof useQueryClient>) => ['knowledge', 'today', 'notifications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
type Box = 'library' | 'mine' | 'review';

/** Search first: the library by topic, my articles, and (heads) articles to review. */
export function KnowledgeScreen({ navigation }: any) {
  const [box, setBox] = useState<Box>('library');
  const [topicId, setTopicId] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'new' | 'helpful'>('helpful');
  const topics = useQuery({ queryKey: ['knowledge', 'topics'], queryFn: () => api<{ items: Topic[] }>('/knowledge/topics').then((r) => r.items) });
  const qs = new URLSearchParams({ box, sort, ...(topicId ? { topicId } : {}), ...(search.trim().length >= 2 ? { q: search.trim() } : {}) });
  const q = useQuery({
    queryKey: ['knowledge', 'list', qs.toString()],
    queryFn: () => api<{ data: { items: Summary[]; canWrite: boolean; canReview: boolean } }>(`/knowledge?${qs}`).then((r) => r.data),
  });
  const items = q.data?.items ?? [];
  const showTopics = box === 'library' && !topicId && search.trim().length < 2;
  return (
    <Screen
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
      footer={q.data?.canWrite ? <Button title="Write an article" icon="create-outline" onPress={() => navigation.navigate('ArticleForm')} /> : undefined}
    >
      <Field label="" value={search} onChangeText={setSearch} placeholder="Search: for example ATM card kept" />
      <Chips
        options={[
          { value: 'library', label: translate('Library') },
          ...(q.data?.canWrite ? [{ value: 'mine', label: translate('Mine') }] : []),
          ...(q.data?.canReview ? [{ value: 'review', label: translate('To review') }] : []),
        ]}
        value={box}
        onChange={(v) => setBox(v as Box)}
      />
      {box === 'library' && topics.data?.length ? (
        <Chips
          options={[{ value: '', label: translate('All topics') }, ...topics.data.map((t) => ({ value: t.id, label: `${translate(t.name)} (${t.articles})` }))]}
          value={topicId}
          onChange={setTopicId}
        />
      ) : null}
      {box === 'library' ? (
        <Chips
          options={[
            { value: 'helpful', label: translate('Most helpful') },
            { value: 'new', label: translate('Newest') },
          ]}
          value={sort}
          onChange={(v) => setSort(v as any)}
        />
      ) : null}
      <Section>
        {items.map((a, i) => (
          <Row
            key={a.id}
            icon={KIND_ICON[a.kind] as any}
            title={a.title}
            subtitle={[translate(a.topic), a.excerpt].filter(Boolean).join(' · ')}
            right={
              a.status !== 'published' ? (
                <Badge text={translate(KB_STATUS_LABELS[a.status])} tone={a.status === 'review' ? 'accent' : 'neutral'} />
              ) : a.helpful ? (
                <Badge text={`👍 ${a.helpful}`} tone="good" />
              ) : undefined
            }
            chevron
            last={i === items.length - 1}
            onPress={() => navigation.navigate('ArticleDetail', { id: a.id })}
          />
        ))}
      </Section>
      {!items.length && !q.isLoading ? (
        <EmptyState
          icon="bulb-outline"
          title={search.trim() ? 'Nothing found' : box === 'review' ? 'Nothing to review' : 'No articles yet'}
          body={
            search.trim()
              ? 'Try other words, or write the answer once you have it.'
              : 'Write down what you know: answers to common questions, how-to steps, lessons learned.'
          }
        />
      ) : null}
      {showTopics && topics.data?.some((t) => t.description) ? (
        <Section title="Topics">
          {topics.data.map((t, i) => (
            <Row
              key={t.id}
              icon="folder-open-outline"
              title={translate(t.name)}
              subtitle={[t.description, tx('{0} articles', String(t.articles))].filter(Boolean).join(' · ')}
              chevron
              last={i === topics.data!.length - 1}
              onPress={() => setTopicId(t.id)}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}

/** Write or change an article: topic, title and text are required; kind and tags are optional. */
export function ArticleForm({ navigation, route }: any) {
  const qc = useQueryClient();
  const toast = useToast();
  const editing: Detail | undefined = route.params?.article;
  const topics = useQuery({ queryKey: ['knowledge', 'topics'], queryFn: () => api<{ items: Topic[] }>('/knowledge/topics').then((r) => r.items) });
  const [topicId, setTopicId] = useState<string | null>(editing?.topicId ?? null);
  const [kind, setKind] = useState<KbKind>(editing?.kind ?? 'answer');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [body, setBody] = useState(editing?.body ?? '');
  const [tags, setTags] = useState((editing?.tags ?? []).join(', '));
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const { err, setErr, bind } = useFormState();
  const save = async (send: boolean) => {
    if (!topicId) return setErr({ banner: '', fields: { topicId: 'Choose a topic' } });
    if (title.trim().length < 5) return setErr({ banner: '', fields: { title: 'Write the question or title' } });
    if (body.trim().length < 10) return setErr({ banner: '', fields: { body: 'Write the answer' } });
    setBusy(send ? 'send' : 'draft');
    const data = {
      topicId,
      kind,
      title: title.trim(),
      body: body.trim(),
      tags: tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    };
    try {
      if (editing) {
        const r = await api<{ data: { status: KbStatus } }>(`/knowledge/${editing.id}`, { method: 'PATCH', body: data });
        refresh(qc);
        toast(r.data.status === 'review' ? 'Sent for review' : 'Saved');
        navigation.goBack();
      } else {
        const r = await api<{ data: { id: string; status: KbStatus } }>('/knowledge', { body: { ...data, send } });
        refresh(qc);
        toast(r.data.status === 'published' ? 'Published' : r.data.status === 'review' ? 'Sent for review' : 'Saved as a draft');
        navigation.replace('ArticleDetail', { id: r.data.id });
      }
    } catch (e) {
      setErr(formErrors(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Screen
      footer={
        editing ? (
          <Button title="Save" onPress={() => save(false)} loading={!!busy} />
        ) : (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button title="Save as a draft" variant="secondary" onPress={() => save(false)} loading={busy === 'draft'} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Send" icon="send" onPress={() => save(true)} loading={busy === 'send'} />
            </View>
          </View>
        )
      }
    >
      <Banner text={err?.banner} />
      <Select
        label="Topic"
        value={topicId}
        options={(topics.data ?? []).map((t) => ({ value: t.id, label: translate(t.name), sub: t.description ?? undefined }))}
        onChange={bind('topicId', setTopicId)}
        error={err?.fields.topicId}
      />
      <Chips options={KB_KINDS.map((k) => ({ value: k, label: translate(KB_KIND_LABELS[k]) }))} value={kind} onChange={(v) => setKind(v as KbKind)} />
      <Field
        label={kind === 'answer' ? 'Question' : 'Title'}
        value={title}
        onChangeText={bind('title', setTitle)}
        error={err?.fields.title}
        placeholder={
          kind === 'answer'
            ? 'For example: ATM kept the card: what do I tell the customer?'
            : kind === 'guide'
              ? 'For example: How to reset a mobile banking PIN'
              : 'For example: Count the vault twice at month end'
        }
      />
      <Field
        label={kind === 'answer' ? 'Answer' : kind === 'guide' ? 'Steps' : 'What happened and what we learned'}
        value={body}
        onChangeText={bind('body', setBody)}
        error={err?.fields.body}
        multiline
      />
      <MoreDetails label="Tags">
        <Field label="Tags" value={tags} onChangeText={setTags} optional placeholder="atm, card, complaint" />
      </MoreDetails>
      {!editing ? <Txt v="small">Send: published at once for heads, or checked by your head first when the organisation wants that.</Txt> : null}
    </Screen>
  );
}

export function ArticleDetail({ route, navigation }: any) {
  const id: string = route.params.id;
  const t = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['knowledge', 'one', id], queryFn: () => api<{ data: Detail }>(`/knowledge/${id}`).then((r) => r.data) });
  const [sheet, setSheet] = useState(false);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  if (!d) return <Screen>{q.error ? <Banner text={(q.error as any).message} /> : null}</Screen>;
  const run = async (fn: () => Promise<any>, msg: string, after?: () => void) => {
    setError(null);
    setBusy(true);
    try {
      const r = await fn();
      refresh(qc);
      toast(translate(r?.data?.status === 'review' ? 'Sent for review' : r?.data?.status === 'published' && msg === 'Sent' ? 'Published' : msg));
      after?.();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const footer = d.can.review ? (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Button
          title="Send back"
          variant="secondary"
          onPress={() => {
            setComment('');
            setError(null);
            setSheet(true);
          }}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Button title="Publish" icon="checkmark" onPress={() => run(() => api(`/knowledge/${id}/review`, { body: { decision: 'publish' } }), 'Published')} />
      </View>
    </View>
  ) : d.can.submit ? (
    <Button title="Send" icon="send" onPress={() => run(() => api(`/knowledge/${id}/submit`, { method: 'POST' }), 'Sent')} />
  ) : undefined;
  return (
    <Screen refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />} footer={footer}>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Badge text={translate(KB_KIND_LABELS[d.kind])} />
          <Badge text={translate(d.topic)} tone="neutral" />
          {d.status !== 'published' ? <Badge text={translate(KB_STATUS_LABELS[d.status])} tone={d.status === 'review' ? 'accent' : 'neutral'} /> : null}
        </View>
        <Txt v="title">{d.title}</Txt>
        <Txt style={{ lineHeight: 22 }}>{d.body}</Txt>
        {d.tags.length ? <Txt v="small">{d.tags.map((x) => `#${x}`).join('  ')}</Txt> : null}
        <Txt v="small">
          {[
            tx('By {0}', d.author),
            d.reviewedBy ? tx('checked by {0}', d.reviewedBy) : null,
            d.publishedAt ? dateText(d.publishedAt.slice(0, 10)) : null,
            tx('{0} readers', String(d.views)),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Txt>
      </Card>
      <Banner text={error} />
      {d.reviewComment && d.status === 'draft' ? <Banner text={tx('Sent back: {0}', d.reviewComment)} /> : null}
      {d.can.feedback ? (
        <Card style={{ gap: 8 }}>
          <Txt v="h3">Did this help?</Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button
                title={tx('Yes ({0})', String(d.helpful))}
                variant={d.myFeedback === true ? 'primary' : 'secondary'}
                icon="thumbs-up-outline"
                onPress={() => run(() => api(`/knowledge/${id}/feedback`, { body: { helpful: true } }), 'Thank you')}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={tx('No ({0})', String(d.notHelpful))}
                variant={d.myFeedback === false ? 'primary' : 'secondary'}
                icon="thumbs-down-outline"
                onPress={() => run(() => api(`/knowledge/${id}/feedback`, { body: { helpful: false } }), 'Thank you')}
              />
            </View>
          </View>
        </Card>
      ) : null}
      {d.related.length ? (
        <Section title="More on this topic">
          {d.related.map((r, i) => (
            <Row
              key={r.id}
              icon={KIND_ICON[r.kind] as any}
              title={r.title}
              chevron
              last={i === d.related.length - 1}
              onPress={() => navigation.push('ArticleDetail', { id: r.id })}
            />
          ))}
        </Section>
      ) : null}
      {d.can.edit || d.can.archive || d.can.restore || d.can.delete ? (
        <Section title="Actions">
          {d.can.edit ? (
            <Row icon="create-outline" title="Change the article" chevron onPress={() => navigation.navigate('ArticleForm', { article: d })} />
          ) : null}
          {d.can.archive ? (
            <Row
              icon="archive-outline"
              title="Archive"
              chevron
              onPress={() => run(() => api(`/knowledge/${id}/status`, { body: { status: 'archived' } }), 'Archived')}
            />
          ) : null}
          {d.can.restore ? (
            <Row
              icon="refresh-outline"
              title="Restore"
              chevron
              onPress={() => run(() => api(`/knowledge/${id}/status`, { body: { status: 'published' } }), 'Restored')}
            />
          ) : null}
          {d.can.delete ? (
            <Row
              icon="trash-outline"
              iconColor={t.c.danger}
              title="Delete"
              last
              onPress={() =>
                run(
                  () => api(`/knowledge/${id}`, { method: 'DELETE' }),
                  'Deleted',
                  () => navigation.goBack(),
                )
              }
            />
          ) : null}
        </Section>
      ) : null}
      <Sheet visible={sheet} onClose={() => setSheet(false)} title={translate('Send back')}>
        <View style={{ padding: 16, gap: 10 }}>
          <Banner text={error} />
          <Field label="What needs to change?" value={comment} onChangeText={setComment} multiline />
          <Button
            title="Send back"
            loading={busy}
            disabled={comment.trim().length < 3}
            onPress={() =>
              run(
                () => api(`/knowledge/${id}/review`, { body: { decision: 'return', comment: comment.trim() } }),
                'Sent back',
                () => setSheet(false),
              )
            }
          />
        </View>
      </Sheet>
    </Screen>
  );
}
