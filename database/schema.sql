-- Bank Leadership Platform: full database schema (PostgreSQL 16), for reading and review.
-- Generated from the migrations in backend/src/db/migrations (0001 to 0027). Do not run this to install:
-- the app creates and updates the database itself (npm run db:migrate, or automatically when the server starts).
--
-- PostgreSQL database dump
--

\restrict uBtHe3CPI0N9k9G4MnaM9ABCbdozbD96ccnf85r27alReaUJf56pvF1IfQlf0cw

-- Dumped from database version 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)
-- Dumped by pg_dump version 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: ltree; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS ltree WITH SCHEMA public;


--
-- Name: EXTENSION ltree; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION ltree IS 'data type for hierarchical tree-like structures';


--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: app_bank_ok(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.app_bank_ok(b uuid) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
      SELECT current_setting('app.is_platform', true) = 'on'
          OR b = nullif(current_setting('app.bank_id', true), '')::uuid
    $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ai_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    provider text NOT NULL,
    config_enc bytea NOT NULL,
    is_local boolean DEFAULT false NOT NULL,
    priority integer DEFAULT 1 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    status text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.ai_connections FORCE ROW LEVEL SECURITY;


--
-- Name: ai_policy; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_policy (
    bank_id uuid NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    features jsonb DEFAULT '{}'::jsonb NOT NULL,
    daily_limit integer DEFAULT 30 NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.ai_policy FORCE ROW LEVEL SECURITY;


--
-- Name: ai_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_requests (
    id bigint NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    feature text NOT NULL,
    provider text NOT NULL,
    model text,
    input_tokens integer,
    output_tokens integer,
    ok boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.ai_requests FORCE ROW LEVEL SECURITY;


--
-- Name: ai_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ai_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ai_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ai_requests_id_seq OWNED BY public.ai_requests.id;


--
-- Name: appointments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.appointments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    title text NOT NULL,
    type text DEFAULT 'work'::text NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone,
    place text,
    people text,
    agenda jsonb DEFAULT '[]'::jsonb NOT NULL,
    reminder_minutes integer DEFAULT 30,
    external_ref text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    reminded_at timestamp with time zone,
    visitor_name text,
    visitor_phone text,
    case_type_id uuid,
    booked_by uuid,
    CONSTRAINT appointments_check CHECK (((ends_at IS NULL) OR (ends_at >= starts_at))),
    CONSTRAINT appointments_type_check CHECK ((type = ANY (ARRAY['work'::text, 'personal'::text])))
);

ALTER TABLE ONLY public.appointments FORCE ROW LEVEL SECURITY;


--
-- Name: approval_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_files (
    request_id uuid NOT NULL,
    file_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    added_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.approval_files FORCE ROW LEVEL SECURITY;


--
-- Name: approval_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    type_id uuid NOT NULL,
    title text NOT NULL,
    details text,
    amount numeric(18,2),
    requested_by uuid NOT NULL,
    org_unit_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    round integer DEFAULT 1 NOT NULL,
    source_type text,
    source_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    CONSTRAINT approval_requests_amount_check CHECK (((amount IS NULL) OR (amount >= (0)::numeric))),
    CONSTRAINT approval_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'returned'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.approval_requests FORCE ROW LEVEL SECURITY;


--
-- Name: approval_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    round integer DEFAULT 1 NOT NULL,
    step_no integer NOT NULL,
    approver_id uuid NOT NULL,
    status text DEFAULT 'waiting'::text NOT NULL,
    comment text,
    decided_at timestamp with time zone,
    CONSTRAINT approval_steps_status_check CHECK ((status = ANY (ARRAY['waiting'::text, 'pending'::text, 'approved'::text, 'rejected'::text, 'returned'::text])))
);

ALTER TABLE ONLY public.approval_steps FORCE ROW LEVEL SECURITY;


--
-- Name: approval_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    key text,
    name text NOT NULL,
    description text,
    has_amount boolean DEFAULT false NOT NULL,
    steps jsonb DEFAULT '[]'::jsonb NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    archived_at timestamp with time zone
);

ALTER TABLE ONLY public.approval_types FORCE ROW LEVEL SECURITY;


--
-- Name: asset_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    service_months integer,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    description text,
    archived_at timestamp with time zone,
    CONSTRAINT asset_categories_service_months_check CHECK (((service_months IS NULL) OR ((service_months >= 1) AND (service_months <= 60))))
);

ALTER TABLE ONLY public.asset_categories FORCE ROW LEVEL SECURITY;


--
-- Name: asset_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    kind text NOT NULL,
    body text,
    cost numeric(18,2),
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    approval_id uuid,
    user_id uuid,
    at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.asset_events FORCE ROW LEVEL SECURITY;


--
-- Name: asset_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_settings (
    bank_id uuid NOT NULL,
    manage_by text DEFAULT 'admin_and_heads'::text NOT NULL,
    repair_approval boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT asset_settings_manage_by_check CHECK ((manage_by = ANY (ARRAY['admin'::text, 'admin_and_heads'::text])))
);

ALTER TABLE ONLY public.asset_settings FORCE ROW LEVEL SECURITY;


--
-- Name: assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    tag text NOT NULL,
    name text NOT NULL,
    category_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    holder_id uuid,
    status text DEFAULT 'in_use'::text NOT NULL,
    condition text DEFAULT 'good'::text NOT NULL,
    serial_no text,
    model text,
    purchase_date date,
    purchase_cost numeric(18,2),
    warranty_until date,
    next_service_on date,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT assets_condition_check CHECK ((condition = ANY (ARRAY['good'::text, 'fair'::text, 'poor'::text, 'broken'::text]))),
    CONSTRAINT assets_purchase_cost_check CHECK (((purchase_cost IS NULL) OR (purchase_cost >= (0)::numeric))),
    CONSTRAINT assets_status_check CHECK ((status = ANY (ARRAY['in_use'::text, 'in_store'::text, 'under_repair'::text, 'disposed'::text, 'lost'::text])))
);

ALTER TABLE ONLY public.assets FORCE ROW LEVEL SECURITY;


--
-- Name: assistant_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assistant_links (
    bank_id uuid NOT NULL,
    assistant_id uuid NOT NULL,
    principal_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.assistant_links FORCE ROW LEVEL SECURITY;


--
-- Name: attendance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    work_date date NOT NULL,
    check_in timestamp with time zone,
    check_out timestamp with time zone,
    status text NOT NULL,
    method text NOT NULL,
    distance_m integer,
    at_office boolean,
    marked_by uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attendance_method_check CHECK ((method = ANY (ARRAY['phone'::text, 'phone_location'::text, 'supervisor'::text, 'device_import'::text]))),
    CONSTRAINT attendance_status_check CHECK ((status = ANY (ARRAY['present'::text, 'late'::text, 'absent'::text, 'leave'::text, 'field'::text, 'holiday'::text])))
);

ALTER TABLE ONLY public.attendance FORCE ROW LEVEL SECURITY;


--
-- Name: audit_findings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_findings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    created_by uuid NOT NULL,
    finding text NOT NULL,
    source text DEFAULT 'own_visit'::text NOT NULL,
    severity text DEFAULT 'medium'::text NOT NULL,
    responsible_id uuid,
    due_date date NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    closing_note text,
    evidence_file_id uuid,
    visit_id uuid,
    closed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT audit_findings_severity_check CHECK ((severity = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
    CONSTRAINT audit_findings_source_check CHECK ((source = ANY (ARRAY['internal_audit'::text, 'regulator'::text, 'own_visit'::text]))),
    CONSTRAINT audit_findings_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'closed'::text])))
);

ALTER TABLE ONLY public.audit_findings FORCE ROW LEVEL SECURITY;


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    bank_id uuid,
    user_id uuid,
    action text NOT NULL,
    entity text NOT NULL,
    entity_id uuid,
    before jsonb,
    after jsonb,
    ip text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.audit_log FORCE ROW LEVEL SECURITY;


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: bank_modules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bank_modules (
    bank_id uuid NOT NULL,
    module_key text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    label text,
    description text
);

ALTER TABLE ONLY public.bank_modules FORCE ROW LEVEL SECURITY;


--
-- Name: banks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.banks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    short_name text NOT NULL,
    logo_file_id uuid,
    primary_color text DEFAULT '#0B2F5B'::text NOT NULL,
    accent_color text DEFAULT '#F7941D'::text NOT NULL,
    timezone text DEFAULT 'Africa/Addis_Ababa'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    org_type text DEFAULT 'bank'::text NOT NULL,
    CONSTRAINT banks_org_type_check CHECK ((org_type = ANY (ARRAY['bank'::text, 'government'::text, 'company'::text, 'other'::text]))),
    CONSTRAINT banks_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))
);

ALTER TABLE ONLY public.banks FORCE ROW LEVEL SECURITY;


--
-- Name: broadcast_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.broadcast_deliveries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    broadcast_id uuid NOT NULL,
    channel text NOT NULL,
    user_id uuid,
    contact_id uuid,
    channel_id uuid,
    name text,
    address text,
    status text DEFAULT 'queued'::text NOT NULL,
    error text,
    provider_ref text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT broadcast_deliveries_channel_check CHECK ((channel = ANY (ARRAY['app'::text, 'sms'::text, 'telegram'::text]))),
    CONSTRAINT broadcast_deliveries_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sent'::text, 'failed'::text, 'skipped'::text])))
);

ALTER TABLE ONLY public.broadcast_deliveries FORCE ROW LEVEL SECURITY;


--
-- Name: broadcasts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.broadcasts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    sender_id uuid NOT NULL,
    message text NOT NULL,
    channels text[] NOT NULL,
    target jsonb NOT NULL,
    target_label text NOT NULL,
    recipient_count integer NOT NULL,
    sms_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.broadcasts FORCE ROW LEVEL SECURITY;


--
-- Name: budget_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.budget_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    fiscal_year text NOT NULL,
    category_id uuid NOT NULL,
    amount numeric(18,2) NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT budget_lines_amount_check CHECK ((amount >= (0)::numeric))
);

ALTER TABLE ONLY public.budget_lines FORCE ROW LEVEL SECURITY;


--
-- Name: budget_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.budget_settings (
    bank_id uuid NOT NULL,
    approval_required boolean DEFAULT true NOT NULL,
    set_by text DEFAULT 'admin'::text NOT NULL,
    fiscal_start_month integer DEFAULT 7 NOT NULL,
    warn_at integer DEFAULT 90 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT budget_settings_fiscal_start_month_check CHECK (((fiscal_start_month >= 1) AND (fiscal_start_month <= 12))),
    CONSTRAINT budget_settings_set_by_check CHECK ((set_by = ANY (ARRAY['admin'::text, 'admin_and_heads'::text]))),
    CONSTRAINT budget_settings_warn_at_check CHECK (((warn_at >= 50) AND (warn_at <= 100)))
);

ALTER TABLE ONLY public.budget_settings FORCE ROW LEVEL SECURITY;


--
-- Name: case_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.case_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    description text,
    days integer,
    confidential boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone,
    CONSTRAINT case_categories_days_check CHECK (((days IS NULL) OR ((days >= 1) AND (days <= 90)))),
    CONSTRAINT case_categories_kind_check CHECK ((kind = ANY (ARRAY['complaint'::text, 'incident'::text])))
);

ALTER TABLE ONLY public.case_categories FORCE ROW LEVEL SECURITY;


--
-- Name: case_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.case_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    case_id uuid NOT NULL,
    kind text NOT NULL,
    body text,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    user_id uuid,
    at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.case_events FORCE ROW LEVEL SECURITY;


--
-- Name: cases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    kind text NOT NULL,
    number text NOT NULL,
    category_id uuid NOT NULL,
    title text NOT NULL,
    description text,
    org_unit_id uuid NOT NULL,
    customer_name text,
    customer_phone text,
    channel text DEFAULT 'in_person'::text NOT NULL,
    severity text DEFAULT 'medium'::text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    confidential boolean DEFAULT false NOT NULL,
    assigned_to uuid,
    occurred_at timestamp with time zone,
    due_on date NOT NULL,
    resolution text,
    resolved_at timestamp with time zone,
    escalated_at timestamp with time zone,
    reported_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cases_kind_check CHECK ((kind = ANY (ARRAY['complaint'::text, 'incident'::text]))),
    CONSTRAINT cases_severity_check CHECK ((severity = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text]))),
    CONSTRAINT cases_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'resolved'::text, 'closed'::text])))
);

ALTER TABLE ONLY public.cases FORCE ROW LEVEL SECURITY;


--
-- Name: channels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    org_unit_id uuid,
    external_id text,
    link_code text,
    created_by uuid,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT channels_kind_check CHECK ((kind = ANY (ARRAY['team'::text, 'telegram'::text])))
);

ALTER TABLE ONLY public.channels FORCE ROW LEVEL SECURITY;


--
-- Name: checklist_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checklist_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    items jsonb NOT NULL,
    is_default boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.checklist_templates FORCE ROW LEVEL SECURITY;


--
-- Name: complaint_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.complaint_settings (
    bank_id uuid NOT NULL,
    complaint_days integer DEFAULT 5 NOT NULL,
    incident_days integer DEFAULT 3 NOT NULL,
    escalate boolean DEFAULT true NOT NULL,
    sms_acknowledge boolean DEFAULT false NOT NULL,
    sms_template text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT complaint_settings_complaint_days_check CHECK (((complaint_days >= 1) AND (complaint_days <= 90))),
    CONSTRAINT complaint_settings_incident_days_check CHECK (((incident_days >= 1) AND (incident_days <= 90)))
);

ALTER TABLE ONLY public.complaint_settings FORCE ROW LEVEL SECURITY;


--
-- Name: contacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    phone text NOT NULL,
    title text,
    department text,
    email text,
    note text,
    consent_at timestamp with time zone,
    consent_method text,
    opted_out_at timestamp with time zone,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    owner_id uuid,
    organisation text,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    follow_up_on date,
    follow_up_note text,
    CONSTRAINT contacts_kind_check CHECK ((kind = ANY (ARRAY['hq'::text, 'vip'::text, 'personal'::text]))),
    CONSTRAINT contacts_personal_owner CHECK (((kind <> 'personal'::text) OR (owner_id IS NOT NULL)))
);

ALTER TABLE ONLY public.contacts FORCE ROW LEVEL SECURITY;


--
-- Name: device_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.device_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    platform text NOT NULL,
    push_token text NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT device_tokens_platform_check CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text, 'web'::text])))
);


--
-- Name: directives; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.directives (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    created_by uuid NOT NULL,
    title text NOT NULL,
    from_name text NOT NULL,
    due_date date NOT NULL,
    memo_number text,
    assignee_id uuid,
    status text DEFAULT 'received'::text NOT NULL,
    note text,
    file_id uuid,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT directives_status_check CHECK ((status = ANY (ARRAY['received'::text, 'assigned'::text, 'in_progress'::text, 'done'::text, 'reported'::text])))
);

ALTER TABLE ONLY public.directives FORCE ROW LEVEL SECURITY;


--
-- Name: document_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_reads (
    bank_id uuid NOT NULL,
    document_id uuid NOT NULL,
    user_id uuid NOT NULL,
    version integer NOT NULL,
    opened_at timestamp with time zone DEFAULT now() NOT NULL,
    confirmed_at timestamp with time zone
);

ALTER TABLE ONLY public.document_reads FORCE ROW LEVEL SECURITY;


--
-- Name: document_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_settings (
    bank_id uuid NOT NULL,
    publish_by text DEFAULT 'admin_and_heads'::text NOT NULL,
    notify_readers boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_settings_publish_by_check CHECK ((publish_by = ANY (ARRAY['admin'::text, 'admin_and_heads'::text])))
);

ALTER TABLE ONLY public.document_settings FORCE ROW LEVEL SECURITY;


--
-- Name: document_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    needs_signoff boolean DEFAULT false NOT NULL,
    must_confirm boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone
);

ALTER TABLE ONLY public.document_types FORCE ROW LEVEL SECURITY;


--
-- Name: document_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    document_id uuid NOT NULL,
    version integer NOT NULL,
    file_id uuid NOT NULL,
    note text,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.document_versions FORCE ROW LEVEL SECURITY;


--
-- Name: documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    type_id uuid NOT NULL,
    title text NOT NULL,
    description text,
    reference_no text,
    org_unit_id uuid,
    audience text DEFAULT 'all'::text NOT NULL,
    unit_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    role_keys text[] DEFAULT '{}'::text[] NOT NULL,
    must_confirm boolean DEFAULT false NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    effective_on date,
    review_on date,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    approval_id uuid,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    CONSTRAINT documents_audience_check CHECK ((audience = ANY (ARRAY['all'::text, 'units'::text, 'roles'::text]))),
    CONSTRAINT documents_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'published'::text, 'archived'::text])))
);

ALTER TABLE ONLY public.documents FORCE ROW LEVEL SECURITY;


--
-- Name: employee_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_profiles (
    user_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    employee_no text,
    manager_id uuid,
    start_date date,
    work_phone text,
    emergency_name text,
    emergency_phone text,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.employee_profiles FORCE ROW LEVEL SECURITY;


--
-- Name: expense_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expense_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    description text,
    archived_at timestamp with time zone
);

ALTER TABLE ONLY public.expense_categories FORCE ROW LEVEL SECURITY;


--
-- Name: expenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expenses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    category_id uuid NOT NULL,
    fiscal_year text NOT NULL,
    amount numeric(18,2) NOT NULL,
    spent_on date NOT NULL,
    description text NOT NULL,
    vendor text,
    status text DEFAULT 'pending'::text NOT NULL,
    approval_id uuid,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    receipt_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    CONSTRAINT expenses_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT expenses_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.expenses FORCE ROW LEVEL SECURITY;


--
-- Name: feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    module_key text,
    message text NOT NULL,
    app_info text,
    status text DEFAULT 'new'::text NOT NULL,
    admin_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT feedback_kind_check CHECK ((kind = ANY (ARRAY['problem'::text, 'idea'::text, 'praise'::text]))),
    CONSTRAINT feedback_status_check CHECK ((status = ANY (ARRAY['new'::text, 'planned'::text, 'done'::text, 'wont'::text])))
);

ALTER TABLE ONLY public.feedback FORCE ROW LEVEL SECURITY;


--
-- Name: files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid,
    owner_id uuid,
    is_private boolean DEFAULT false NOT NULL,
    storage_key text NOT NULL,
    file_name text NOT NULL,
    mime_type text NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.files FORCE ROW LEVEL SECURITY;


--
-- Name: guide_pages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guide_pages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    std_key text,
    module_key text,
    title text NOT NULL,
    description text,
    steps text[] DEFAULT '{}'::text[] NOT NULL,
    image text,
    role_keys text[] DEFAULT '{}'::text[] NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.guide_pages FORCE ROW LEVEL SECURITY;


--
-- Name: guide_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guide_state (
    bank_id uuid NOT NULL,
    seeded_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.guide_state FORCE ROW LEVEL SECURITY;


--
-- Name: idempotency_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.idempotency_keys (
    user_id uuid NOT NULL,
    key text NOT NULL,
    bank_id uuid,
    method text NOT NULL,
    path text NOT NULL,
    status integer,
    body jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.idempotency_keys FORCE ROW LEVEL SECURITY;


--
-- Name: integrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.integrations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    kind text NOT NULL,
    provider text NOT NULL,
    config_enc bytea NOT NULL,
    public jsonb DEFAULT '{}'::jsonb NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    status text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT integrations_kind_check CHECK ((kind = ANY (ARRAY['sms'::text, 'telegram'::text, 'ai'::text, 'microsoft'::text])))
);

ALTER TABLE ONLY public.integrations FORCE ROW LEVEL SECURITY;


--
-- Name: jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jobs (
    id bigint NOT NULL,
    bank_id uuid,
    kind text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 5 NOT NULL,
    run_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    done_at timestamp with time zone,
    CONSTRAINT jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.jobs FORCE ROW LEVEL SECURITY;


--
-- Name: jobs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.jobs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: jobs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.jobs_id_seq OWNED BY public.jobs.id;


--
-- Name: kb_articles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_articles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    topic_id uuid NOT NULL,
    kind text DEFAULT 'answer'::text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    org_unit_id uuid,
    author_id uuid NOT NULL,
    reviewed_by uuid,
    review_comment text,
    views integer DEFAULT 0 NOT NULL,
    helpful integer DEFAULT 0 NOT NULL,
    not_helpful integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    CONSTRAINT kb_articles_kind_check CHECK ((kind = ANY (ARRAY['answer'::text, 'guide'::text, 'lesson'::text]))),
    CONSTRAINT kb_articles_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'review'::text, 'published'::text, 'archived'::text])))
);

ALTER TABLE ONLY public.kb_articles FORCE ROW LEVEL SECURITY;


--
-- Name: kb_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_feedback (
    bank_id uuid NOT NULL,
    article_id uuid NOT NULL,
    user_id uuid NOT NULL,
    helpful boolean NOT NULL,
    viewed_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.kb_feedback FORCE ROW LEVEL SECURITY;


--
-- Name: kb_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_settings (
    bank_id uuid NOT NULL,
    write_by text DEFAULT 'everyone'::text NOT NULL,
    review_required boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT kb_settings_write_by_check CHECK ((write_by = ANY (ARRAY['everyone'::text, 'heads'::text, 'admin'::text])))
);

ALTER TABLE ONLY public.kb_settings FORCE ROW LEVEL SECURITY;


--
-- Name: kb_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_topics (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone
);

ALTER TABLE ONLY public.kb_topics FORCE ROW LEVEL SECURITY;


--
-- Name: kb_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_views (
    bank_id uuid NOT NULL,
    article_id uuid NOT NULL,
    user_id uuid NOT NULL
);

ALTER TABLE ONLY public.kb_views FORCE ROW LEVEL SECURITY;


--
-- Name: key_customers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.key_customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    phone text,
    relationship text,
    last_contact_date date,
    next_contact_date date,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT key_customers_relationship_check CHECK ((relationship = ANY (ARRAY['depositor'::text, 'borrower'::text, 'both'::text])))
);

ALTER TABLE ONLY public.key_customers FORCE ROW LEVEL SECURITY;


--
-- Name: knex_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knex_migrations (
    id integer NOT NULL,
    name character varying(255),
    batch integer,
    migration_time timestamp with time zone
);


--
-- Name: knex_migrations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.knex_migrations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: knex_migrations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.knex_migrations_id_seq OWNED BY public.knex_migrations.id;


--
-- Name: knex_migrations_lock; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.knex_migrations_lock (
    index integer NOT NULL,
    is_locked integer
);


--
-- Name: knex_migrations_lock_index_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.knex_migrations_lock_index_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: knex_migrations_lock_index_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.knex_migrations_lock_index_seq OWNED BY public.knex_migrations_lock.index;


--
-- Name: kpi_definitions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kpi_definitions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    key text NOT NULL,
    label text NOT NULL,
    unit text DEFAULT 'count'::text NOT NULL,
    higher_is_better boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    source text DEFAULT 'branch_data'::text NOT NULL,
    aggregate text DEFAULT 'last'::text NOT NULL,
    description text,
    archived_at timestamp with time zone,
    CONSTRAINT kpi_definitions_aggregate_check CHECK ((aggregate = ANY (ARRAY['sum'::text, 'last'::text, 'average'::text]))),
    CONSTRAINT kpi_definitions_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'branch_data'::text, 'visitors_served'::text, 'tasks_on_time'::text, 'attendance_rate'::text]))),
    CONSTRAINT kpi_definitions_unit_check CHECK ((unit = ANY (ARRAY['ETB'::text, '%'::text, 'count'::text, 'days'::text, 'score'::text])))
);

ALTER TABLE ONLY public.kpi_definitions FORCE ROW LEVEL SECURITY;


--
-- Name: kpi_values; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kpi_values (
    bank_id uuid NOT NULL,
    upload_id uuid,
    org_unit_id uuid NOT NULL,
    kpi_id uuid NOT NULL,
    period_date date NOT NULL,
    plan numeric(18,2),
    actual numeric(18,2)
);

ALTER TABLE ONLY public.kpi_values FORCE ROW LEVEL SECURITY;


--
-- Name: label_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.label_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    role_key text NOT NULL,
    label text NOT NULL,
    reason text,
    status text DEFAULT 'pending'::text NOT NULL,
    requested_by uuid NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT label_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);

ALTER TABLE ONLY public.label_requests FORCE ROW LEVEL SECURITY;


--
-- Name: leave_adjustments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_adjustments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    leave_type_id uuid NOT NULL,
    year integer NOT NULL,
    days numeric(6,1) NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.leave_adjustments FORCE ROW LEVEL SECURITY;


--
-- Name: leave_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    leave_type_id uuid NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    days numeric(6,1) NOT NULL,
    reason text,
    status text DEFAULT 'pending'::text NOT NULL,
    manager_id uuid,
    manager_at timestamp with time zone,
    hr_by uuid,
    hr_at timestamp with time zone,
    decision_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT leave_requests_check CHECK ((end_date >= start_date)),
    CONSTRAINT leave_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'pending_hr'::text, 'approved'::text, 'declined'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.leave_requests FORCE ROW LEVEL SECURITY;


--
-- Name: leave_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    days_per_year numeric(6,1),
    extra_every_2_years numeric(4,1) DEFAULT 0 NOT NULL,
    paid boolean DEFAULT true NOT NULL,
    needs_document boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    description text,
    archived_at timestamp with time zone
);

ALTER TABLE ONLY public.leave_types FORCE ROW LEVEL SECURITY;


--
-- Name: letter_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.letter_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    letter_id uuid NOT NULL,
    author_id uuid NOT NULL,
    kind text NOT NULL,
    body text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT letter_events_kind_check CHECK ((kind = ANY (ARRAY['comment'::text, 'submitted'::text, 'changes_requested'::text, 'edited'::text, 'signed'::text, 'withdrawn'::text, 'shared'::text])))
);

ALTER TABLE ONLY public.letter_events FORCE ROW LEVEL SECURITY;


--
-- Name: letter_shares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.letter_shares (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    letter_id uuid NOT NULL,
    token_hash text NOT NULL,
    created_by uuid NOT NULL,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    view_count integer DEFAULT 0 NOT NULL,
    last_viewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.letter_shares FORCE ROW LEVEL SECURITY;


--
-- Name: letters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.letters (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid,
    signer_id uuid NOT NULL,
    drafter_id uuid NOT NULL,
    language text DEFAULT 'en'::text NOT NULL,
    recipient_name text NOT NULL,
    recipient_title text,
    recipient_org text,
    recipient_address text,
    subject text NOT NULL,
    body text NOT NULL,
    cc text,
    their_ref text,
    enclosures text,
    status text DEFAULT 'draft'::text NOT NULL,
    memo_number text,
    letter_date date,
    signer_name text,
    signer_title text,
    verify_code text,
    pdf_file_id uuid,
    pdf_sha256 text,
    submitted_at timestamp with time zone,
    signed_at timestamp with time zone,
    withdrawn_at timestamp with time zone,
    withdraw_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT letters_language_check CHECK ((language = ANY (ARRAY['en'::text, 'am'::text]))),
    CONSTRAINT letters_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'changes_requested'::text, 'signed'::text, 'withdrawn'::text])))
);

ALTER TABLE ONLY public.letters FORCE ROW LEVEL SECURITY;


--
-- Name: mail_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    provider text DEFAULT 'imap'::text NOT NULL,
    email_address text NOT NULL,
    display_name text,
    credentials_enc bytea NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    last_error text,
    last_sync_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_accounts_provider_check CHECK ((provider = ANY (ARRAY['imap'::text, 'm365'::text, 'gmail'::text]))),
    CONSTRAINT mail_accounts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'reauth_needed'::text, 'disabled'::text])))
);

ALTER TABLE ONLY public.mail_accounts FORCE ROW LEVEL SECURITY;


--
-- Name: mail_drafts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_drafts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    account_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    author_id uuid NOT NULL,
    to_addrs text[] DEFAULT '{}'::text[] NOT NULL,
    cc_addrs text[] DEFAULT '{}'::text[] NOT NULL,
    bcc_addrs text[] DEFAULT '{}'::text[] NOT NULL,
    subject text DEFAULT ''::text NOT NULL,
    body_text text DEFAULT ''::text NOT NULL,
    attachment_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    in_reply_to text,
    status text DEFAULT 'draft'::text NOT NULL,
    error text,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mail_drafts_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'sent'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.mail_drafts FORCE ROW LEVEL SECURITY;


--
-- Name: mail_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    account_id uuid NOT NULL,
    folder text NOT NULL,
    uid bigint NOT NULL,
    message_id text,
    from_addr text,
    from_name text,
    to_addrs text[] DEFAULT '{}'::text[] NOT NULL,
    cc_addrs text[] DEFAULT '{}'::text[] NOT NULL,
    subject text,
    received_at timestamp with time zone NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    has_attachments boolean DEFAULT false NOT NULL
);

ALTER TABLE ONLY public.mail_messages FORCE ROW LEVEL SECURITY;


--
-- Name: memo_counters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.memo_counters (
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    period text NOT NULL,
    last_seq integer DEFAULT 0 NOT NULL
);

ALTER TABLE ONLY public.memo_counters FORCE ROW LEVEL SECURITY;


--
-- Name: message_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.message_reads (
    channel_id uuid NOT NULL,
    user_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    last_read_at timestamp with time zone NOT NULL
);

ALTER TABLE ONLY public.message_reads FORCE ROW LEVEL SECURITY;


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    channel_id uuid NOT NULL,
    sender_user_id uuid,
    sender_external text,
    body text,
    file_id uuid,
    external_message_id text,
    delivery text,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT messages_delivery_check CHECK ((delivery = ANY (ARRAY['queued'::text, 'sent'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.messages FORCE ROW LEVEL SECURITY;


--
-- Name: note_shares; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.note_shares (
    note_id uuid NOT NULL,
    user_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    can_edit boolean DEFAULT false NOT NULL,
    shared_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.note_shares FORCE ROW LEVEL SECURITY;


--
-- Name: notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    type text DEFAULT 'quick'::text NOT NULL,
    title text,
    body text NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    pinned boolean DEFAULT false NOT NULL,
    appointment_id uuid,
    search tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, ((COALESCE(title, ''::text) || ' '::text) || body))) STORED,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    source text,
    attendees text,
    agenda text[] DEFAULT '{}'::text[] NOT NULL,
    decisions text[] DEFAULT '{}'::text[] NOT NULL,
    edited_by uuid,
    CONSTRAINT notes_type_check CHECK ((type = ANY (ARRAY['meeting'::text, 'quick'::text, 'idea'::text, 'personal'::text])))
);

ALTER TABLE ONLY public.notes FORCE ROW LEVEL SECURITY;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    event text NOT NULL,
    title text NOT NULL,
    body text,
    link text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.notifications FORCE ROW LEVEL SECURITY;


--
-- Name: oauth_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_states (
    state text NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    verifier text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.oauth_states FORCE ROW LEVEL SECURITY;


--
-- Name: onboarding_imports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.onboarding_imports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    created_by uuid NOT NULL,
    file_name text,
    status text DEFAULT 'validated'::text NOT NULL,
    plan jsonb DEFAULT '{}'::jsonb NOT NULL,
    result jsonb,
    welcome_file_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    imported_at timestamp with time zone,
    CONSTRAINT onboarding_imports_status_check CHECK ((status = ANY (ARRAY['validated'::text, 'imported'::text, 'discarded'::text])))
);

ALTER TABLE ONLY public.onboarding_imports FORCE ROW LEVEL SECURITY;


--
-- Name: org_level_labels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.org_level_labels (
    bank_id uuid NOT NULL,
    level smallint NOT NULL,
    label text NOT NULL
);

ALTER TABLE ONLY public.org_level_labels FORCE ROW LEVEL SECURITY;


--
-- Name: org_units; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.org_units (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    parent_id uuid,
    level smallint NOT NULL,
    name text NOT NULL,
    code text,
    path public.ltree NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    latitude double precision,
    longitude double precision
);

ALTER TABLE ONLY public.org_units FORCE ROW LEVEL SECURITY;


--
-- Name: people_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.people_settings (
    bank_id uuid NOT NULL,
    attendance_methods text[] DEFAULT '{phone,supervisor}'::text[] NOT NULL,
    work_days integer[] DEFAULT '{1,2,3,4,5}'::integer[] NOT NULL,
    work_start time without time zone DEFAULT '08:30:00'::time without time zone NOT NULL,
    work_end time without time zone DEFAULT '17:30:00'::time without time zone NOT NULL,
    late_after_minutes integer DEFAULT 15 NOT NULL,
    office_radius_m integer DEFAULT 300 NOT NULL,
    leave_approval text DEFAULT 'manager'::text NOT NULL,
    hr_user_id uuid,
    profile_visibility text DEFAULT 'managers'::text NOT NULL,
    holidays date[] DEFAULT '{}'::date[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT people_settings_late_after_minutes_check CHECK (((late_after_minutes >= 0) AND (late_after_minutes <= 240))),
    CONSTRAINT people_settings_leave_approval_check CHECK ((leave_approval = ANY (ARRAY['manager'::text, 'manager_then_hr'::text]))),
    CONSTRAINT people_settings_office_radius_m_check CHECK (((office_radius_m >= 50) AND (office_radius_m <= 5000))),
    CONSTRAINT people_settings_profile_visibility_check CHECK ((profile_visibility = ANY (ARRAY['managers'::text, 'everyone'::text])))
);

ALTER TABLE ONLY public.people_settings FORCE ROW LEVEL SECURITY;


--
-- Name: pms_evaluations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pms_evaluations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    period_key text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    self_comment text,
    self_behaviours jsonb,
    manager_id uuid,
    behaviours jsonb,
    manager_comment text,
    kpi_score numeric(6,2),
    behaviour_score numeric(6,2),
    total numeric(6,2),
    band text,
    employee_comment text,
    reviewer_id uuid,
    reviewer_comment text,
    self_at timestamp with time zone,
    rated_at timestamp with time zone,
    acknowledged_at timestamp with time zone,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pms_evaluations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'self_done'::text, 'rated'::text, 'acknowledged'::text, 'reviewed'::text])))
);

ALTER TABLE ONLY public.pms_evaluations FORCE ROW LEVEL SECURITY;


--
-- Name: pms_position_kpis; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pms_position_kpis (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    role_key text,
    position_id uuid,
    kpi_id uuid NOT NULL,
    weight numeric(5,1) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    CONSTRAINT pms_position_kpis_check CHECK (((role_key IS NULL) <> (position_id IS NULL))),
    CONSTRAINT pms_position_kpis_weight_check CHECK (((weight > (0)::numeric) AND (weight <= (100)::numeric)))
);

ALTER TABLE ONLY public.pms_position_kpis FORCE ROW LEVEL SECURITY;


--
-- Name: pms_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pms_results (
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    kpi_id uuid NOT NULL,
    month text NOT NULL,
    value numeric(18,2) NOT NULL,
    status text NOT NULL,
    note text,
    entered_by uuid,
    confirmed_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pms_results_month_check CHECK ((month ~ '^\d{4}-\d{2}$'::text)),
    CONSTRAINT pms_results_status_check CHECK ((status = ANY (ARRAY['submitted'::text, 'confirmed'::text, 'returned'::text])))
);

ALTER TABLE ONLY public.pms_results FORCE ROW LEVEL SECURITY;


--
-- Name: pms_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pms_settings (
    bank_id uuid NOT NULL,
    period text DEFAULT 'half'::text NOT NULL,
    fiscal_start_month integer DEFAULT 7 NOT NULL,
    results_weight integer DEFAULT 70 NOT NULL,
    entry text DEFAULT 'self_then_manager'::text NOT NULL,
    second_review boolean DEFAULT false NOT NULL,
    bands jsonb DEFAULT '[]'::jsonb NOT NULL,
    behaviours jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pms_settings_entry_check CHECK ((entry = ANY (ARRAY['self_then_manager'::text, 'manager_only'::text]))),
    CONSTRAINT pms_settings_fiscal_start_month_check CHECK (((fiscal_start_month >= 1) AND (fiscal_start_month <= 12))),
    CONSTRAINT pms_settings_period_check CHECK ((period = ANY (ARRAY['quarter'::text, 'half'::text, 'year'::text]))),
    CONSTRAINT pms_settings_results_weight_check CHECK (((results_weight >= 0) AND (results_weight <= 100)))
);

ALTER TABLE ONLY public.pms_settings FORCE ROW LEVEL SECURITY;


--
-- Name: pms_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pms_targets (
    bank_id uuid NOT NULL,
    user_id uuid NOT NULL,
    kpi_id uuid NOT NULL,
    period_key text NOT NULL,
    target numeric(18,2) NOT NULL,
    set_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.pms_targets FORCE ROW LEVEL SECURITY;


--
-- Name: positions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.positions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    base_role text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT positions_base_role_check CHECK ((base_role = ANY (ARRAY['bank_admin'::text, 'regional_director'::text, 'area_manager'::text, 'area_officer'::text, 'branch_manager'::text, 'branch_supervisor'::text, 'branch_officer'::text, 'assistant'::text, 'reception'::text])))
);

ALTER TABLE ONLY public.positions FORCE ROW LEVEL SECURITY;


--
-- Name: project_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_members (
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    role text DEFAULT 'member'::text NOT NULL,
    CONSTRAINT project_members_role_check CHECK ((role = ANY (ARRAY['member'::text, 'viewer'::text])))
);

ALTER TABLE ONLY public.project_members FORCE ROW LEVEL SECURITY;


--
-- Name: project_milestones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_milestones (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    title text NOT NULL,
    due_date date,
    done_at timestamp with time zone,
    sort_order integer DEFAULT 0 NOT NULL
);

ALTER TABLE ONLY public.project_milestones FORCE ROW LEVEL SECURITY;


--
-- Name: project_updates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    user_id uuid,
    body text NOT NULL,
    progress integer,
    spent_add numeric(18,2),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_updates_progress_check CHECK (((progress >= 0) AND (progress <= 100)))
);

ALTER TABLE ONLY public.project_updates FORCE ROW LEVEL SECURITY;


--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    goal text,
    owner_id uuid NOT NULL,
    org_unit_id uuid,
    status text DEFAULT 'active'::text NOT NULL,
    priority text DEFAULT 'normal'::text NOT NULL,
    start_date date,
    end_date date,
    budget numeric(18,2),
    spent numeric(18,2) DEFAULT 0 NOT NULL,
    progress integer,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT projects_check CHECK (((end_date IS NULL) OR (start_date IS NULL) OR (end_date >= start_date))),
    CONSTRAINT projects_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text]))),
    CONSTRAINT projects_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'active'::text, 'on_hold'::text, 'done'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.projects FORCE ROW LEVEL SECURITY;


--
-- Name: refresh_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.refresh_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    device_info text,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: report_occurrences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.report_occurrences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    schedule_id uuid NOT NULL,
    due_date date NOT NULL,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    submitted_by uuid NOT NULL,
    file_id uuid
);

ALTER TABLE ONLY public.report_occurrences FORCE ROW LEVEL SECURITY;


--
-- Name: report_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.report_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    recipient text,
    repeat text NOT NULL,
    day smallint,
    start_date date DEFAULT CURRENT_DATE NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT report_schedules_repeat_check CHECK ((repeat = ANY (ARRAY['weekly'::text, 'monthly'::text, 'quarterly'::text, 'once'::text])))
);

ALTER TABLE ONLY public.report_schedules FORCE ROW LEVEL SECURITY;


--
-- Name: role_labels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.role_labels (
    bank_id uuid NOT NULL,
    role_key text NOT NULL,
    label text NOT NULL,
    hidden boolean DEFAULT false NOT NULL
);

ALTER TABLE ONLY public.role_labels FORCE ROW LEVEL SECURITY;


--
-- Name: signer_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.signer_profiles (
    user_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    name_on_letter text,
    title_on_letter text,
    title_on_letter_am text,
    signature_file_id uuid,
    stamp_file_id uuid,
    letterhead_file_id uuid,
    letterhead_top integer DEFAULT 150 NOT NULL,
    memo_prefix text DEFAULT ''::text NOT NULL,
    memo_format text DEFAULT '{PREFIX}/{SEQ}/{YEAR}'::text NOT NULL,
    closing_en text DEFAULT 'Yours sincerely,'::text NOT NULL,
    closing_am text DEFAULT 'ከሰላምታ ጋር'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT signer_profiles_letterhead_top_check CHECK (((letterhead_top >= 60) AND (letterhead_top <= 300)))
);

ALTER TABLE ONLY public.signer_profiles FORCE ROW LEVEL SECURITY;


--
-- Name: staff_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    author_id uuid NOT NULL,
    employee_user_id uuid,
    employee_name text NOT NULL,
    type text NOT NULL,
    what_happened text NOT NULL,
    event_date date DEFAULT CURRENT_DATE NOT NULL,
    action_taken text,
    follow_up_date date,
    evidence_file_id uuid,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT staff_records_action_taken_check CHECK ((action_taken = ANY (ARRAY['comment'::text, 'advice'::text, 'first_warning'::text, 'final_warning'::text, 'escalated'::text]))),
    CONSTRAINT staff_records_status_check CHECK ((status = ANY (ARRAY['open'::text, 'improved'::text, 'escalated'::text, 'closed'::text]))),
    CONSTRAINT staff_records_type_check CHECK ((type = ANY (ARRAY['note'::text, 'mistake'::text, 'good_work'::text, 'warning'::text])))
);

ALTER TABLE ONLY public.staff_records FORCE ROW LEVEL SECURITY;


--
-- Name: task_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    task_id uuid NOT NULL,
    author_id uuid NOT NULL,
    body text,
    file_id uuid,
    new_status text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.task_comments FORCE ROW LEVEL SECURITY;


--
-- Name: tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid,
    created_by uuid NOT NULL,
    assignee_id uuid NOT NULL,
    is_private boolean DEFAULT false NOT NULL,
    title text NOT NULL,
    note text,
    due_date date NOT NULL,
    priority text DEFAULT 'normal'::text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    source_type text,
    source_id uuid,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT tasks_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text]))),
    CONSTRAINT tasks_source_type_check CHECK ((source_type = ANY (ARRAY['directive'::text, 'finding'::text, 'visit'::text, 'note'::text, 'message'::text, 'email'::text, 'project'::text]))),
    CONSTRAINT tasks_status_check CHECK ((status = ANY (ARRAY['new'::text, 'in_progress'::text, 'done'::text, 'need_help'::text])))
);

ALTER TABLE ONLY public.tasks FORCE ROW LEVEL SECURITY;


--
-- Name: upload_mappings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.upload_mappings (
    bank_id uuid NOT NULL,
    kind text NOT NULL,
    mapping jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT upload_mappings_kind_check CHECK ((kind = ANY (ARRAY['kpi'::text, 'watchlist'::text])))
);

ALTER TABLE ONLY public.upload_mappings FORCE ROW LEVEL SECURITY;


--
-- Name: uploads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.uploads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    kind text NOT NULL,
    file_id uuid,
    file_name text,
    period_date date NOT NULL,
    uploaded_by uuid NOT NULL,
    status text DEFAULT 'validated'::text NOT NULL,
    row_count integer DEFAULT 0 NOT NULL,
    error_count integer DEFAULT 0 NOT NULL,
    errors jsonb DEFAULT '[]'::jsonb NOT NULL,
    parsed_rows jsonb DEFAULT '[]'::jsonb NOT NULL,
    imported_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT uploads_kind_check CHECK ((kind = ANY (ARRAY['kpi'::text, 'watchlist'::text]))),
    CONSTRAINT uploads_status_check CHECK ((status = ANY (ARRAY['validated'::text, 'imported'::text, 'discarded'::text])))
);

ALTER TABLE ONLY public.uploads FORCE ROW LEVEL SECURITY;


--
-- Name: user_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_settings (
    user_id uuid NOT NULL,
    theme text DEFAULT 'light'::text NOT NULL,
    font_size text DEFAULT 'medium'::text NOT NULL,
    layout text DEFAULT 'tabs'::text NOT NULL,
    home_order jsonb DEFAULT '[]'::jsonb NOT NULL,
    notification_prefs jsonb DEFAULT '{}'::jsonb NOT NULL,
    photo_file_id uuid,
    email_signature text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_summary_on date,
    language text DEFAULT 'en'::text NOT NULL,
    calendar text DEFAULT 'gregorian'::text NOT NULL,
    CONSTRAINT user_settings_calendar_check CHECK ((calendar = ANY (ARRAY['gregorian'::text, 'ethiopian'::text, 'both'::text]))),
    CONSTRAINT user_settings_font_size_check CHECK ((font_size = ANY (ARRAY['small'::text, 'medium'::text, 'large'::text]))),
    CONSTRAINT user_settings_language_check CHECK ((language = ANY (ARRAY['en'::text, 'am'::text]))),
    CONSTRAINT user_settings_layout_check CHECK ((layout = ANY (ARRAY['tabs'::text, 'sidebar'::text]))),
    CONSTRAINT user_settings_theme_check CHECK ((theme = ANY (ARRAY['light'::text, 'dark'::text, 'system'::text])))
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid,
    org_unit_id uuid,
    role_key text NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    phone text,
    password_hash text NOT NULL,
    pin_hash text,
    failed_pins integer DEFAULT 0 NOT NULL,
    must_change_password boolean DEFAULT true NOT NULL,
    failed_logins integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    status text DEFAULT 'active'::text NOT NULL,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    position_id uuid,
    ai_data_off text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT users_check CHECK (((role_key = 'super_admin'::text) = (bank_id IS NULL))),
    CONSTRAINT users_role_key_check CHECK ((role_key = ANY (ARRAY['super_admin'::text, 'bank_admin'::text, 'regional_director'::text, 'area_manager'::text, 'area_officer'::text, 'branch_manager'::text, 'branch_supervisor'::text, 'branch_officer'::text, 'assistant'::text, 'reception'::text]))),
    CONSTRAINT users_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))
);

ALTER TABLE ONLY public.users FORCE ROW LEVEL SECURITY;


--
-- Name: visit_answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visit_answers (
    visit_id uuid NOT NULL,
    bank_id uuid NOT NULL,
    item_key text NOT NULL,
    answer text NOT NULL,
    note text,
    photo_file_id uuid,
    CONSTRAINT visit_answers_answer_check CHECK ((answer = ANY (ARRAY['ok'::text, 'issue'::text, 'na'::text])))
);

ALTER TABLE ONLY public.visit_answers FORCE ROW LEVEL SECURITY;


--
-- Name: visitor_case_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visitor_case_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    name text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    description text,
    archived_at timestamp with time zone
);

ALTER TABLE ONLY public.visitor_case_types FORCE ROW LEVEL SECURITY;


--
-- Name: visitor_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visitor_settings (
    bank_id uuid NOT NULL,
    gate_device text DEFAULT 'both'::text NOT NULL,
    reception_can_book boolean DEFAULT false NOT NULL,
    sms_appointment boolean DEFAULT true NOT NULL,
    sms_queue boolean DEFAULT false NOT NULL,
    sms_call_in boolean DEFAULT false NOT NULL,
    sms_language text DEFAULT 'am'::text NOT NULL,
    sms_template_en text,
    sms_template_am text,
    retention_days integer DEFAULT 90 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT visitor_settings_gate_device_check CHECK ((gate_device = ANY (ARRAY['phone'::text, 'tablet'::text, 'both'::text]))),
    CONSTRAINT visitor_settings_retention_days_check CHECK (((retention_days >= 30) AND (retention_days <= 365))),
    CONSTRAINT visitor_settings_sms_language_check CHECK ((sms_language = ANY (ARRAY['en'::text, 'am'::text, 'both'::text])))
);

ALTER TABLE ONLY public.visitor_settings FORCE ROW LEVEL SECURITY;


--
-- Name: visitor_visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visitor_visits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    unit_id uuid,
    host_id uuid NOT NULL,
    registered_by uuid,
    appointment_id uuid,
    visit_date date NOT NULL,
    name text,
    phone text,
    case_type_id uuid,
    purpose text,
    party_size integer DEFAULT 1 NOT NULL,
    status text NOT NULL,
    queue_no integer,
    arrived_at timestamp with time zone DEFAULT now() NOT NULL,
    accepted_at timestamp with time zone,
    called_at timestamp with time zone,
    started_at timestamp with time zone,
    ended_at timestamp with time zone,
    left_at timestamp with time zone,
    handled_by uuid,
    reason text,
    redirected_to uuid,
    private_note text,
    anonymised_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT visitor_visits_party_size_check CHECK (((party_size >= 1) AND (party_size <= 50))),
    CONSTRAINT visitor_visits_status_check CHECK ((status = ANY (ARRAY['waiting'::text, 'queued'::text, 'called'::text, 'in_meeting'::text, 'done'::text, 'redirected'::text, 'rescheduled'::text, 'declined'::text, 'left'::text])))
);

ALTER TABLE ONLY public.visitor_visits FORCE ROW LEVEL SECURITY;


--
-- Name: visits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.visits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    visitor_id uuid NOT NULL,
    template_id uuid,
    items jsonb NOT NULL,
    planned_date date NOT NULL,
    status text DEFAULT 'planned'::text NOT NULL,
    score numeric(5,1),
    note text,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT visits_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'completed'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.visits FORCE ROW LEVEL SECURITY;


--
-- Name: watchlist_loans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.watchlist_loans (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bank_id uuid NOT NULL,
    org_unit_id uuid NOT NULL,
    upload_id uuid,
    borrower_name text NOT NULL,
    amount numeric(18,2) NOT NULL,
    days_overdue integer,
    next_action text,
    next_action_date date,
    resolved_at timestamp with time zone,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.watchlist_loans FORCE ROW LEVEL SECURITY;


--
-- Name: ai_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_requests ALTER COLUMN id SET DEFAULT nextval('public.ai_requests_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: jobs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs ALTER COLUMN id SET DEFAULT nextval('public.jobs_id_seq'::regclass);


--
-- Name: knex_migrations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knex_migrations ALTER COLUMN id SET DEFAULT nextval('public.knex_migrations_id_seq'::regclass);


--
-- Name: knex_migrations_lock index; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knex_migrations_lock ALTER COLUMN index SET DEFAULT nextval('public.knex_migrations_lock_index_seq'::regclass);


--
-- Name: ai_connections ai_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_connections
    ADD CONSTRAINT ai_connections_pkey PRIMARY KEY (id);


--
-- Name: ai_policy ai_policy_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_policy
    ADD CONSTRAINT ai_policy_pkey PRIMARY KEY (bank_id);


--
-- Name: ai_requests ai_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_requests
    ADD CONSTRAINT ai_requests_pkey PRIMARY KEY (id);


--
-- Name: appointments appointments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_pkey PRIMARY KEY (id);


--
-- Name: approval_files approval_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_files
    ADD CONSTRAINT approval_files_pkey PRIMARY KEY (request_id, file_id);


--
-- Name: approval_requests approval_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_requests
    ADD CONSTRAINT approval_requests_pkey PRIMARY KEY (id);


--
-- Name: approval_steps approval_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_steps
    ADD CONSTRAINT approval_steps_pkey PRIMARY KEY (id);


--
-- Name: approval_steps approval_steps_request_id_round_step_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_steps
    ADD CONSTRAINT approval_steps_request_id_round_step_no_key UNIQUE (request_id, round, step_no);


--
-- Name: approval_types approval_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_types
    ADD CONSTRAINT approval_types_pkey PRIMARY KEY (id);


--
-- Name: asset_categories asset_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_categories
    ADD CONSTRAINT asset_categories_pkey PRIMARY KEY (id);


--
-- Name: asset_events asset_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_events
    ADD CONSTRAINT asset_events_pkey PRIMARY KEY (id);


--
-- Name: asset_settings asset_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_settings
    ADD CONSTRAINT asset_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: assets assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_pkey PRIMARY KEY (id);


--
-- Name: assistant_links assistant_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_links
    ADD CONSTRAINT assistant_links_pkey PRIMARY KEY (assistant_id, principal_id);


--
-- Name: attendance attendance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_pkey PRIMARY KEY (id);


--
-- Name: attendance attendance_user_id_work_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_user_id_work_date_key UNIQUE (user_id, work_date);


--
-- Name: audit_findings audit_findings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_findings
    ADD CONSTRAINT audit_findings_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: bank_modules bank_modules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_modules
    ADD CONSTRAINT bank_modules_pkey PRIMARY KEY (bank_id, module_key);


--
-- Name: banks banks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.banks
    ADD CONSTRAINT banks_pkey PRIMARY KEY (id);


--
-- Name: banks banks_short_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.banks
    ADD CONSTRAINT banks_short_name_key UNIQUE (short_name);


--
-- Name: broadcast_deliveries broadcast_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcast_deliveries
    ADD CONSTRAINT broadcast_deliveries_pkey PRIMARY KEY (id);


--
-- Name: broadcasts broadcasts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcasts
    ADD CONSTRAINT broadcasts_pkey PRIMARY KEY (id);


--
-- Name: budget_lines budget_lines_org_unit_id_fiscal_year_category_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_lines
    ADD CONSTRAINT budget_lines_org_unit_id_fiscal_year_category_id_key UNIQUE (org_unit_id, fiscal_year, category_id);


--
-- Name: budget_lines budget_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_lines
    ADD CONSTRAINT budget_lines_pkey PRIMARY KEY (id);


--
-- Name: budget_settings budget_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_settings
    ADD CONSTRAINT budget_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: case_categories case_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_categories
    ADD CONSTRAINT case_categories_pkey PRIMARY KEY (id);


--
-- Name: case_events case_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_events
    ADD CONSTRAINT case_events_pkey PRIMARY KEY (id);


--
-- Name: cases cases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cases
    ADD CONSTRAINT cases_pkey PRIMARY KEY (id);


--
-- Name: channels channels_bank_id_kind_external_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_bank_id_kind_external_id_key UNIQUE (bank_id, kind, external_id);


--
-- Name: channels channels_link_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_link_code_key UNIQUE (link_code);


--
-- Name: channels channels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_pkey PRIMARY KEY (id);


--
-- Name: checklist_templates checklist_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checklist_templates
    ADD CONSTRAINT checklist_templates_pkey PRIMARY KEY (id);


--
-- Name: complaint_settings complaint_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.complaint_settings
    ADD CONSTRAINT complaint_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: contacts contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_pkey PRIMARY KEY (id);


--
-- Name: device_tokens device_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_pkey PRIMARY KEY (id);


--
-- Name: device_tokens device_tokens_push_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_push_token_key UNIQUE (push_token);


--
-- Name: directives directives_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directives
    ADD CONSTRAINT directives_pkey PRIMARY KEY (id);


--
-- Name: document_reads document_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_reads
    ADD CONSTRAINT document_reads_pkey PRIMARY KEY (document_id, user_id, version);


--
-- Name: document_settings document_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_settings
    ADD CONSTRAINT document_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: document_types document_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_types
    ADD CONSTRAINT document_types_pkey PRIMARY KEY (id);


--
-- Name: document_versions document_versions_document_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_document_id_version_key UNIQUE (document_id, version);


--
-- Name: document_versions document_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_pkey PRIMARY KEY (id);


--
-- Name: documents documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_pkey PRIMARY KEY (id);


--
-- Name: employee_profiles employee_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_profiles
    ADD CONSTRAINT employee_profiles_pkey PRIMARY KEY (user_id);


--
-- Name: expense_categories expense_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_categories
    ADD CONSTRAINT expense_categories_pkey PRIMARY KEY (id);


--
-- Name: expenses expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_pkey PRIMARY KEY (id);


--
-- Name: feedback feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_pkey PRIMARY KEY (id);


--
-- Name: files files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_pkey PRIMARY KEY (id);


--
-- Name: files files_storage_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_storage_key_key UNIQUE (storage_key);


--
-- Name: guide_pages guide_pages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guide_pages
    ADD CONSTRAINT guide_pages_pkey PRIMARY KEY (id);


--
-- Name: guide_state guide_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guide_state
    ADD CONSTRAINT guide_state_pkey PRIMARY KEY (bank_id);


--
-- Name: idempotency_keys idempotency_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_pkey PRIMARY KEY (user_id, key);


--
-- Name: integrations integrations_bank_id_kind_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.integrations
    ADD CONSTRAINT integrations_bank_id_kind_key UNIQUE (bank_id, kind);


--
-- Name: integrations integrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.integrations
    ADD CONSTRAINT integrations_pkey PRIMARY KEY (id);


--
-- Name: jobs jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);


--
-- Name: kb_articles kb_articles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_articles
    ADD CONSTRAINT kb_articles_pkey PRIMARY KEY (id);


--
-- Name: kb_feedback kb_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_feedback
    ADD CONSTRAINT kb_feedback_pkey PRIMARY KEY (article_id, user_id);


--
-- Name: kb_settings kb_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_settings
    ADD CONSTRAINT kb_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: kb_topics kb_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_topics
    ADD CONSTRAINT kb_topics_pkey PRIMARY KEY (id);


--
-- Name: kb_views kb_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_views
    ADD CONSTRAINT kb_views_pkey PRIMARY KEY (article_id, user_id);


--
-- Name: key_customers key_customers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.key_customers
    ADD CONSTRAINT key_customers_pkey PRIMARY KEY (id);


--
-- Name: knex_migrations_lock knex_migrations_lock_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knex_migrations_lock
    ADD CONSTRAINT knex_migrations_lock_pkey PRIMARY KEY (index);


--
-- Name: knex_migrations knex_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.knex_migrations
    ADD CONSTRAINT knex_migrations_pkey PRIMARY KEY (id);


--
-- Name: kpi_definitions kpi_definitions_bank_id_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_definitions
    ADD CONSTRAINT kpi_definitions_bank_id_key_key UNIQUE (bank_id, key);


--
-- Name: kpi_definitions kpi_definitions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_definitions
    ADD CONSTRAINT kpi_definitions_pkey PRIMARY KEY (id);


--
-- Name: kpi_values kpi_values_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_values
    ADD CONSTRAINT kpi_values_pkey PRIMARY KEY (org_unit_id, kpi_id, period_date);


--
-- Name: label_requests label_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.label_requests
    ADD CONSTRAINT label_requests_pkey PRIMARY KEY (id);


--
-- Name: leave_adjustments leave_adjustments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_adjustments
    ADD CONSTRAINT leave_adjustments_pkey PRIMARY KEY (id);


--
-- Name: leave_requests leave_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_pkey PRIMARY KEY (id);


--
-- Name: leave_types leave_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_types
    ADD CONSTRAINT leave_types_pkey PRIMARY KEY (id);


--
-- Name: letter_events letter_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_events
    ADD CONSTRAINT letter_events_pkey PRIMARY KEY (id);


--
-- Name: letter_shares letter_shares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_shares
    ADD CONSTRAINT letter_shares_pkey PRIMARY KEY (id);


--
-- Name: letter_shares letter_shares_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_shares
    ADD CONSTRAINT letter_shares_token_hash_key UNIQUE (token_hash);


--
-- Name: letters letters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letters
    ADD CONSTRAINT letters_pkey PRIMARY KEY (id);


--
-- Name: letters letters_verify_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letters
    ADD CONSTRAINT letters_verify_code_key UNIQUE (verify_code);


--
-- Name: mail_accounts mail_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_pkey PRIMARY KEY (id);


--
-- Name: mail_accounts mail_accounts_user_id_email_address_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_user_id_email_address_key UNIQUE (user_id, email_address);


--
-- Name: mail_drafts mail_drafts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_pkey PRIMARY KEY (id);


--
-- Name: mail_messages mail_messages_account_id_folder_uid_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_account_id_folder_uid_key UNIQUE (account_id, folder, uid);


--
-- Name: mail_messages mail_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_pkey PRIMARY KEY (id);


--
-- Name: memo_counters memo_counters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.memo_counters
    ADD CONSTRAINT memo_counters_pkey PRIMARY KEY (user_id, period);


--
-- Name: message_reads message_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_reads
    ADD CONSTRAINT message_reads_pkey PRIMARY KEY (channel_id, user_id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: note_shares note_shares_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.note_shares
    ADD CONSTRAINT note_shares_pkey PRIMARY KEY (note_id, user_id);


--
-- Name: notes notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: oauth_states oauth_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_states
    ADD CONSTRAINT oauth_states_pkey PRIMARY KEY (state);


--
-- Name: onboarding_imports onboarding_imports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_imports
    ADD CONSTRAINT onboarding_imports_pkey PRIMARY KEY (id);


--
-- Name: org_level_labels org_level_labels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.org_level_labels
    ADD CONSTRAINT org_level_labels_pkey PRIMARY KEY (bank_id, level);


--
-- Name: org_units org_units_bank_id_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.org_units
    ADD CONSTRAINT org_units_bank_id_code_key UNIQUE (bank_id, code);


--
-- Name: org_units org_units_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.org_units
    ADD CONSTRAINT org_units_pkey PRIMARY KEY (id);


--
-- Name: people_settings people_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people_settings
    ADD CONSTRAINT people_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: pms_evaluations pms_evaluations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_evaluations
    ADD CONSTRAINT pms_evaluations_pkey PRIMARY KEY (id);


--
-- Name: pms_evaluations pms_evaluations_user_id_period_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_evaluations
    ADD CONSTRAINT pms_evaluations_user_id_period_key_key UNIQUE (user_id, period_key);


--
-- Name: pms_position_kpis pms_position_kpis_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_position_kpis
    ADD CONSTRAINT pms_position_kpis_pkey PRIMARY KEY (id);


--
-- Name: pms_results pms_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_results
    ADD CONSTRAINT pms_results_pkey PRIMARY KEY (user_id, kpi_id, month);


--
-- Name: pms_settings pms_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_settings
    ADD CONSTRAINT pms_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: pms_targets pms_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_targets
    ADD CONSTRAINT pms_targets_pkey PRIMARY KEY (user_id, kpi_id, period_key);


--
-- Name: positions positions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions
    ADD CONSTRAINT positions_pkey PRIMARY KEY (id);


--
-- Name: project_members project_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_pkey PRIMARY KEY (project_id, user_id);


--
-- Name: project_milestones project_milestones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_milestones
    ADD CONSTRAINT project_milestones_pkey PRIMARY KEY (id);


--
-- Name: project_updates project_updates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_updates
    ADD CONSTRAINT project_updates_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: refresh_tokens refresh_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id);


--
-- Name: refresh_tokens refresh_tokens_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_token_hash_key UNIQUE (token_hash);


--
-- Name: report_occurrences report_occurrences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_occurrences
    ADD CONSTRAINT report_occurrences_pkey PRIMARY KEY (id);


--
-- Name: report_occurrences report_occurrences_schedule_id_due_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_occurrences
    ADD CONSTRAINT report_occurrences_schedule_id_due_date_key UNIQUE (schedule_id, due_date);


--
-- Name: report_schedules report_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_schedules
    ADD CONSTRAINT report_schedules_pkey PRIMARY KEY (id);


--
-- Name: role_labels role_labels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_labels
    ADD CONSTRAINT role_labels_pkey PRIMARY KEY (bank_id, role_key);


--
-- Name: signer_profiles signer_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signer_profiles
    ADD CONSTRAINT signer_profiles_pkey PRIMARY KEY (user_id);


--
-- Name: staff_records staff_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_records
    ADD CONSTRAINT staff_records_pkey PRIMARY KEY (id);


--
-- Name: task_comments task_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comments
    ADD CONSTRAINT task_comments_pkey PRIMARY KEY (id);


--
-- Name: tasks tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_pkey PRIMARY KEY (id);


--
-- Name: upload_mappings upload_mappings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_mappings
    ADD CONSTRAINT upload_mappings_pkey PRIMARY KEY (bank_id, kind);


--
-- Name: uploads uploads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uploads
    ADD CONSTRAINT uploads_pkey PRIMARY KEY (id);


--
-- Name: user_settings user_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_settings
    ADD CONSTRAINT user_settings_pkey PRIMARY KEY (user_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: visit_answers visit_answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_answers
    ADD CONSTRAINT visit_answers_pkey PRIMARY KEY (visit_id, item_key);


--
-- Name: visitor_case_types visitor_case_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_case_types
    ADD CONSTRAINT visitor_case_types_pkey PRIMARY KEY (id);


--
-- Name: visitor_settings visitor_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_settings
    ADD CONSTRAINT visitor_settings_pkey PRIMARY KEY (bank_id);


--
-- Name: visitor_visits visitor_visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_pkey PRIMARY KEY (id);


--
-- Name: visits visits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_pkey PRIMARY KEY (id);


--
-- Name: watchlist_loans watchlist_loans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.watchlist_loans
    ADD CONSTRAINT watchlist_loans_pkey PRIMARY KEY (id);


--
-- Name: ai_connections_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_connections_bank ON public.ai_connections USING btree (bank_id, priority);


--
-- Name: ai_requests_user_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_requests_user_day ON public.ai_requests USING btree (user_id, created_at);


--
-- Name: appointments_owner_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX appointments_owner_start ON public.appointments USING btree (owner_id, starts_at) WHERE (deleted_at IS NULL);


--
-- Name: appointments_visitor_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX appointments_visitor_phone ON public.appointments USING btree (bank_id, visitor_phone) WHERE (visitor_phone IS NOT NULL);


--
-- Name: approval_requests_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX approval_requests_bank ON public.approval_requests USING btree (bank_id, status);


--
-- Name: approval_requests_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX approval_requests_by ON public.approval_requests USING btree (requested_by, created_at DESC);


--
-- Name: approval_steps_approver; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX approval_steps_approver ON public.approval_steps USING btree (approver_id, status);


--
-- Name: approval_types_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX approval_types_name ON public.approval_types USING btree (bank_id, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: asset_categories_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX asset_categories_name ON public.asset_categories USING btree (bank_id, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: asset_events_asset; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX asset_events_asset ON public.asset_events USING btree (asset_id, at DESC);


--
-- Name: assets_holder; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assets_holder ON public.assets USING btree (holder_id);


--
-- Name: assets_tag; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX assets_tag ON public.assets USING btree (bank_id, lower(tag));


--
-- Name: assets_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assets_unit ON public.assets USING btree (org_unit_id, status);


--
-- Name: attendance_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_day ON public.attendance USING btree (bank_id, work_date);


--
-- Name: audit_log_bank_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_log_bank_time ON public.audit_log USING btree (bank_id, created_at DESC);


--
-- Name: case_categories_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX case_categories_name ON public.case_categories USING btree (bank_id, kind, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: case_events_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX case_events_case ON public.case_events USING btree (case_id, at DESC);


--
-- Name: cases_assigned; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cases_assigned ON public.cases USING btree (assigned_to, status);


--
-- Name: cases_number; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX cases_number ON public.cases USING btree (bank_id, number);


--
-- Name: cases_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cases_unit ON public.cases USING btree (org_unit_id, status);


--
-- Name: channels_team_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX channels_team_unit ON public.channels USING btree (org_unit_id) WHERE (kind = 'team'::text);


--
-- Name: contacts_personal; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX contacts_personal ON public.contacts USING btree (owner_id, name) WHERE ((kind = 'personal'::text) AND (deleted_at IS NULL));


--
-- Name: deliveries_broadcast; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX deliveries_broadcast ON public.broadcast_deliveries USING btree (broadcast_id);


--
-- Name: directives_unit_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX directives_unit_due ON public.directives USING btree (org_unit_id, due_date) WHERE (deleted_at IS NULL);


--
-- Name: document_types_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX document_types_name ON public.document_types USING btree (bank_id, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: documents_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX documents_bank ON public.documents USING btree (bank_id, status, updated_at DESC);


--
-- Name: employee_profiles_manager; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX employee_profiles_manager ON public.employee_profiles USING btree (manager_id);


--
-- Name: employee_profiles_no; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX employee_profiles_no ON public.employee_profiles USING btree (bank_id, lower(employee_no)) WHERE (employee_no IS NOT NULL);


--
-- Name: expense_categories_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX expense_categories_name ON public.expense_categories USING btree (bank_id, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: expenses_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX expenses_by ON public.expenses USING btree (created_by, created_at DESC);


--
-- Name: expenses_unit_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX expenses_unit_year ON public.expenses USING btree (org_unit_id, fiscal_year, status);


--
-- Name: feedback_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX feedback_bank ON public.feedback USING btree (bank_id, created_at DESC);


--
-- Name: findings_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX findings_unit ON public.audit_findings USING btree (org_unit_id, status) WHERE (deleted_at IS NULL);


--
-- Name: guide_pages_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX guide_pages_bank ON public.guide_pages USING btree (bank_id, sort_order);


--
-- Name: idempotency_keys_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idempotency_keys_created ON public.idempotency_keys USING btree (created_at);


--
-- Name: jobs_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX jobs_due ON public.jobs USING btree (run_at) WHERE (status = 'queued'::text);


--
-- Name: kb_articles_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX kb_articles_bank ON public.kb_articles USING btree (bank_id, status, updated_at DESC);


--
-- Name: kb_topics_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX kb_topics_name ON public.kb_topics USING btree (bank_id, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: kpi_values_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX kpi_values_period ON public.kpi_values USING btree (bank_id, period_date);


--
-- Name: leave_requests_days; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX leave_requests_days ON public.leave_requests USING btree (bank_id, start_date, end_date) WHERE (status = 'approved'::text);


--
-- Name: leave_requests_manager; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX leave_requests_manager ON public.leave_requests USING btree (manager_id, status);


--
-- Name: leave_requests_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX leave_requests_user ON public.leave_requests USING btree (user_id, start_date);


--
-- Name: leave_types_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX leave_types_name ON public.leave_types USING btree (bank_id, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: letter_events_letter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX letter_events_letter ON public.letter_events USING btree (letter_id, created_at);


--
-- Name: letter_shares_letter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX letter_shares_letter ON public.letter_shares USING btree (letter_id);


--
-- Name: letters_drafter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX letters_drafter ON public.letters USING btree (drafter_id, status) WHERE (deleted_at IS NULL);


--
-- Name: letters_memo_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX letters_memo_unique ON public.letters USING btree (signer_id, memo_number) WHERE (memo_number IS NOT NULL);


--
-- Name: letters_signer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX letters_signer ON public.letters USING btree (signer_id, status) WHERE (deleted_at IS NULL);


--
-- Name: mail_messages_list; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_messages_list ON public.mail_messages USING btree (account_id, folder, received_at DESC);


--
-- Name: messages_channel_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX messages_channel_time ON public.messages USING btree (channel_id, sent_at DESC);


--
-- Name: note_shares_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX note_shares_user ON public.note_shares USING btree (user_id);


--
-- Name: notes_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notes_owner ON public.notes USING btree (owner_id, pinned DESC, updated_at DESC) WHERE (deleted_at IS NULL);


--
-- Name: notes_search; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notes_search ON public.notes USING gin (search);


--
-- Name: notifications_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user ON public.notifications USING btree (user_id, created_at DESC);


--
-- Name: org_units_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX org_units_bank ON public.org_units USING btree (bank_id);


--
-- Name: org_units_path_gist; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX org_units_path_gist ON public.org_units USING gist (path);


--
-- Name: pms_position_kpis_one; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX pms_position_kpis_one ON public.pms_position_kpis USING btree (bank_id, COALESCE(role_key, ''::text), COALESCE((position_id)::text, ''::text), kpi_id);


--
-- Name: positions_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX positions_name ON public.positions USING btree (bank_id, lower(name));


--
-- Name: project_members_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_members_user ON public.project_members USING btree (user_id);


--
-- Name: project_updates_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_updates_project ON public.project_updates USING btree (project_id, created_at DESC);


--
-- Name: projects_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX projects_bank ON public.projects USING btree (bank_id, status) WHERE (deleted_at IS NULL);


--
-- Name: refresh_tokens_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX refresh_tokens_user ON public.refresh_tokens USING btree (user_id);


--
-- Name: staff_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX staff_author ON public.staff_records USING btree (author_id, employee_name) WHERE (deleted_at IS NULL);


--
-- Name: task_comments_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX task_comments_task ON public.task_comments USING btree (task_id, created_at);


--
-- Name: tasks_assignee_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tasks_assignee_due ON public.tasks USING btree (assignee_id, due_date) WHERE (deleted_at IS NULL);


--
-- Name: tasks_creator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tasks_creator ON public.tasks USING btree (created_by) WHERE (deleted_at IS NULL);


--
-- Name: tasks_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX tasks_source ON public.tasks USING btree (source_type, source_id) WHERE (deleted_at IS NULL);


--
-- Name: uploads_bank; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX uploads_bank ON public.uploads USING btree (bank_id, created_at DESC);


--
-- Name: users_bank_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_bank_unit ON public.users USING btree (bank_id, org_unit_id);


--
-- Name: users_email_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_unique ON public.users USING btree (lower(email));


--
-- Name: visitor_case_types_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX visitor_case_types_name ON public.visitor_case_types USING btree (bank_id, lower(name)) WHERE (archived_at IS NULL);


--
-- Name: visitor_visits_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visitor_visits_day ON public.visitor_visits USING btree (bank_id, visit_date, host_id);


--
-- Name: visitor_visits_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visitor_visits_phone ON public.visitor_visits USING btree (bank_id, phone) WHERE (phone IS NOT NULL);


--
-- Name: visitor_visits_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX visitor_visits_queue ON public.visitor_visits USING btree (host_id, visit_date, queue_no) WHERE (queue_no IS NOT NULL);


--
-- Name: visits_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX visits_unit ON public.visits USING btree (org_unit_id, planned_date);


--
-- Name: watchlist_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX watchlist_unit ON public.watchlist_loans USING btree (org_unit_id) WHERE (resolved_at IS NULL);


--
-- Name: ai_connections ai_connections_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_connections
    ADD CONSTRAINT ai_connections_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: ai_policy ai_policy_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_policy
    ADD CONSTRAINT ai_policy_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: ai_requests ai_requests_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_requests
    ADD CONSTRAINT ai_requests_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: ai_requests ai_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_requests
    ADD CONSTRAINT ai_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: appointments appointments_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: appointments appointments_booked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_booked_by_fkey FOREIGN KEY (booked_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: appointments appointments_case_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_case_type_id_fkey FOREIGN KEY (case_type_id) REFERENCES public.visitor_case_types(id) ON DELETE SET NULL;


--
-- Name: appointments appointments_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: approval_files approval_files_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_files
    ADD CONSTRAINT approval_files_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: approval_files approval_files_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_files
    ADD CONSTRAINT approval_files_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: approval_files approval_files_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_files
    ADD CONSTRAINT approval_files_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id) ON DELETE CASCADE;


--
-- Name: approval_files approval_files_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_files
    ADD CONSTRAINT approval_files_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.approval_requests(id) ON DELETE CASCADE;


--
-- Name: approval_requests approval_requests_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_requests
    ADD CONSTRAINT approval_requests_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: approval_requests approval_requests_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_requests
    ADD CONSTRAINT approval_requests_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id) ON DELETE SET NULL;


--
-- Name: approval_requests approval_requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_requests
    ADD CONSTRAINT approval_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: approval_requests approval_requests_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_requests
    ADD CONSTRAINT approval_requests_type_id_fkey FOREIGN KEY (type_id) REFERENCES public.approval_types(id);


--
-- Name: approval_steps approval_steps_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_steps
    ADD CONSTRAINT approval_steps_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.users(id);


--
-- Name: approval_steps approval_steps_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_steps
    ADD CONSTRAINT approval_steps_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: approval_steps approval_steps_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_steps
    ADD CONSTRAINT approval_steps_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.approval_requests(id) ON DELETE CASCADE;


--
-- Name: approval_types approval_types_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_types
    ADD CONSTRAINT approval_types_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: asset_categories asset_categories_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_categories
    ADD CONSTRAINT asset_categories_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: asset_events asset_events_approval_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_events
    ADD CONSTRAINT asset_events_approval_id_fkey FOREIGN KEY (approval_id) REFERENCES public.approval_requests(id) ON DELETE SET NULL;


--
-- Name: asset_events asset_events_asset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_events
    ADD CONSTRAINT asset_events_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id) ON DELETE CASCADE;


--
-- Name: asset_events asset_events_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_events
    ADD CONSTRAINT asset_events_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: asset_events asset_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_events
    ADD CONSTRAINT asset_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: asset_settings asset_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_settings
    ADD CONSTRAINT asset_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: assets assets_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: assets assets_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.asset_categories(id);


--
-- Name: assets assets_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: assets assets_holder_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_holder_id_fkey FOREIGN KEY (holder_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: assets assets_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: assistant_links assistant_links_assistant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_links
    ADD CONSTRAINT assistant_links_assistant_id_fkey FOREIGN KEY (assistant_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: assistant_links assistant_links_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_links
    ADD CONSTRAINT assistant_links_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: assistant_links assistant_links_principal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_links
    ADD CONSTRAINT assistant_links_principal_id_fkey FOREIGN KEY (principal_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: attendance attendance_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: attendance attendance_marked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_marked_by_fkey FOREIGN KEY (marked_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: attendance attendance_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance
    ADD CONSTRAINT attendance_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: audit_findings audit_findings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_findings
    ADD CONSTRAINT audit_findings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: audit_findings audit_findings_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_findings
    ADD CONSTRAINT audit_findings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: audit_findings audit_findings_evidence_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_findings
    ADD CONSTRAINT audit_findings_evidence_file_id_fkey FOREIGN KEY (evidence_file_id) REFERENCES public.files(id);


--
-- Name: audit_findings audit_findings_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_findings
    ADD CONSTRAINT audit_findings_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: audit_findings audit_findings_responsible_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_findings
    ADD CONSTRAINT audit_findings_responsible_id_fkey FOREIGN KEY (responsible_id) REFERENCES public.users(id);


--
-- Name: audit_findings audit_findings_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_findings
    ADD CONSTRAINT audit_findings_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.visits(id);


--
-- Name: bank_modules bank_modules_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bank_modules
    ADD CONSTRAINT bank_modules_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: broadcast_deliveries broadcast_deliveries_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcast_deliveries
    ADD CONSTRAINT broadcast_deliveries_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: broadcast_deliveries broadcast_deliveries_broadcast_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcast_deliveries
    ADD CONSTRAINT broadcast_deliveries_broadcast_id_fkey FOREIGN KEY (broadcast_id) REFERENCES public.broadcasts(id) ON DELETE CASCADE;


--
-- Name: broadcast_deliveries broadcast_deliveries_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcast_deliveries
    ADD CONSTRAINT broadcast_deliveries_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.channels(id);


--
-- Name: broadcast_deliveries broadcast_deliveries_contact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcast_deliveries
    ADD CONSTRAINT broadcast_deliveries_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES public.contacts(id);


--
-- Name: broadcast_deliveries broadcast_deliveries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcast_deliveries
    ADD CONSTRAINT broadcast_deliveries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: broadcasts broadcasts_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcasts
    ADD CONSTRAINT broadcasts_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: broadcasts broadcasts_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcasts
    ADD CONSTRAINT broadcasts_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(id);


--
-- Name: budget_lines budget_lines_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_lines
    ADD CONSTRAINT budget_lines_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: budget_lines budget_lines_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_lines
    ADD CONSTRAINT budget_lines_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.expense_categories(id) ON DELETE CASCADE;


--
-- Name: budget_lines budget_lines_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_lines
    ADD CONSTRAINT budget_lines_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id) ON DELETE CASCADE;


--
-- Name: budget_lines budget_lines_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_lines
    ADD CONSTRAINT budget_lines_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: budget_settings budget_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.budget_settings
    ADD CONSTRAINT budget_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: case_categories case_categories_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_categories
    ADD CONSTRAINT case_categories_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: case_events case_events_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_events
    ADD CONSTRAINT case_events_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: case_events case_events_case_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_events
    ADD CONSTRAINT case_events_case_id_fkey FOREIGN KEY (case_id) REFERENCES public.cases(id) ON DELETE CASCADE;


--
-- Name: case_events case_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.case_events
    ADD CONSTRAINT case_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: cases cases_assigned_to_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cases
    ADD CONSTRAINT cases_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: cases cases_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cases
    ADD CONSTRAINT cases_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: cases cases_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cases
    ADD CONSTRAINT cases_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.case_categories(id);


--
-- Name: cases cases_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cases
    ADD CONSTRAINT cases_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: cases cases_reported_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cases
    ADD CONSTRAINT cases_reported_by_fkey FOREIGN KEY (reported_by) REFERENCES public.users(id);


--
-- Name: channels channels_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: channels channels_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: channels channels_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: checklist_templates checklist_templates_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checklist_templates
    ADD CONSTRAINT checklist_templates_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: complaint_settings complaint_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.complaint_settings
    ADD CONSTRAINT complaint_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: contacts contacts_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: contacts contacts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: contacts contacts_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.contacts
    ADD CONSTRAINT contacts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: device_tokens device_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: directives directives_assignee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directives
    ADD CONSTRAINT directives_assignee_id_fkey FOREIGN KEY (assignee_id) REFERENCES public.users(id);


--
-- Name: directives directives_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directives
    ADD CONSTRAINT directives_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: directives directives_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directives
    ADD CONSTRAINT directives_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: directives directives_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directives
    ADD CONSTRAINT directives_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id);


--
-- Name: directives directives_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.directives
    ADD CONSTRAINT directives_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: document_reads document_reads_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_reads
    ADD CONSTRAINT document_reads_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: document_reads document_reads_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_reads
    ADD CONSTRAINT document_reads_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;


--
-- Name: document_reads document_reads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_reads
    ADD CONSTRAINT document_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: document_settings document_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_settings
    ADD CONSTRAINT document_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: document_types document_types_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_types
    ADD CONSTRAINT document_types_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: document_versions document_versions_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: document_versions document_versions_document_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.documents(id) ON DELETE CASCADE;


--
-- Name: document_versions document_versions_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id);


--
-- Name: document_versions document_versions_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: documents documents_approval_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_approval_id_fkey FOREIGN KEY (approval_id) REFERENCES public.approval_requests(id) ON DELETE SET NULL;


--
-- Name: documents documents_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: documents documents_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: documents documents_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id) ON DELETE SET NULL;


--
-- Name: documents documents_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_type_id_fkey FOREIGN KEY (type_id) REFERENCES public.document_types(id);


--
-- Name: employee_profiles employee_profiles_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_profiles
    ADD CONSTRAINT employee_profiles_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: employee_profiles employee_profiles_manager_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_profiles
    ADD CONSTRAINT employee_profiles_manager_id_fkey FOREIGN KEY (manager_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: employee_profiles employee_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_profiles
    ADD CONSTRAINT employee_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: expense_categories expense_categories_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_categories
    ADD CONSTRAINT expense_categories_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: expenses expenses_approval_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_approval_id_fkey FOREIGN KEY (approval_id) REFERENCES public.approval_requests(id) ON DELETE SET NULL;


--
-- Name: expenses expenses_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: expenses expenses_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.expense_categories(id);


--
-- Name: expenses expenses_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: expenses expenses_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: feedback feedback_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: feedback feedback_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback
    ADD CONSTRAINT feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: files files_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: files files_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.files
    ADD CONSTRAINT files_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: guide_pages guide_pages_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guide_pages
    ADD CONSTRAINT guide_pages_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: guide_state guide_state_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guide_state
    ADD CONSTRAINT guide_state_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: idempotency_keys idempotency_keys_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: idempotency_keys idempotency_keys_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: integrations integrations_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.integrations
    ADD CONSTRAINT integrations_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: jobs jobs_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: kb_articles kb_articles_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_articles
    ADD CONSTRAINT kb_articles_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: kb_articles kb_articles_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_articles
    ADD CONSTRAINT kb_articles_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: kb_articles kb_articles_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_articles
    ADD CONSTRAINT kb_articles_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id) ON DELETE SET NULL;


--
-- Name: kb_articles kb_articles_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_articles
    ADD CONSTRAINT kb_articles_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: kb_articles kb_articles_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_articles
    ADD CONSTRAINT kb_articles_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.kb_topics(id);


--
-- Name: kb_feedback kb_feedback_article_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_feedback
    ADD CONSTRAINT kb_feedback_article_id_fkey FOREIGN KEY (article_id) REFERENCES public.kb_articles(id) ON DELETE CASCADE;


--
-- Name: kb_feedback kb_feedback_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_feedback
    ADD CONSTRAINT kb_feedback_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: kb_feedback kb_feedback_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_feedback
    ADD CONSTRAINT kb_feedback_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: kb_settings kb_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_settings
    ADD CONSTRAINT kb_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: kb_topics kb_topics_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_topics
    ADD CONSTRAINT kb_topics_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: kb_views kb_views_article_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_views
    ADD CONSTRAINT kb_views_article_id_fkey FOREIGN KEY (article_id) REFERENCES public.kb_articles(id) ON DELETE CASCADE;


--
-- Name: kb_views kb_views_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_views
    ADD CONSTRAINT kb_views_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: kb_views kb_views_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_views
    ADD CONSTRAINT kb_views_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: key_customers key_customers_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.key_customers
    ADD CONSTRAINT key_customers_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: key_customers key_customers_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.key_customers
    ADD CONSTRAINT key_customers_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: key_customers key_customers_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.key_customers
    ADD CONSTRAINT key_customers_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: kpi_definitions kpi_definitions_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_definitions
    ADD CONSTRAINT kpi_definitions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: kpi_values kpi_values_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_values
    ADD CONSTRAINT kpi_values_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: kpi_values kpi_values_kpi_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_values
    ADD CONSTRAINT kpi_values_kpi_id_fkey FOREIGN KEY (kpi_id) REFERENCES public.kpi_definitions(id) ON DELETE CASCADE;


--
-- Name: kpi_values kpi_values_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_values
    ADD CONSTRAINT kpi_values_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: kpi_values kpi_values_upload_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kpi_values
    ADD CONSTRAINT kpi_values_upload_id_fkey FOREIGN KEY (upload_id) REFERENCES public.uploads(id);


--
-- Name: label_requests label_requests_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.label_requests
    ADD CONSTRAINT label_requests_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: label_requests label_requests_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.label_requests
    ADD CONSTRAINT label_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id);


--
-- Name: label_requests label_requests_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.label_requests
    ADD CONSTRAINT label_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: leave_adjustments leave_adjustments_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_adjustments
    ADD CONSTRAINT leave_adjustments_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: leave_adjustments leave_adjustments_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_adjustments
    ADD CONSTRAINT leave_adjustments_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: leave_adjustments leave_adjustments_leave_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_adjustments
    ADD CONSTRAINT leave_adjustments_leave_type_id_fkey FOREIGN KEY (leave_type_id) REFERENCES public.leave_types(id) ON DELETE CASCADE;


--
-- Name: leave_adjustments leave_adjustments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_adjustments
    ADD CONSTRAINT leave_adjustments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: leave_requests leave_requests_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: leave_requests leave_requests_hr_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_hr_by_fkey FOREIGN KEY (hr_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: leave_requests leave_requests_leave_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_leave_type_id_fkey FOREIGN KEY (leave_type_id) REFERENCES public.leave_types(id);


--
-- Name: leave_requests leave_requests_manager_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_manager_id_fkey FOREIGN KEY (manager_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: leave_requests leave_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: leave_types leave_types_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_types
    ADD CONSTRAINT leave_types_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: letter_events letter_events_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_events
    ADD CONSTRAINT letter_events_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: letter_events letter_events_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_events
    ADD CONSTRAINT letter_events_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: letter_events letter_events_letter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_events
    ADD CONSTRAINT letter_events_letter_id_fkey FOREIGN KEY (letter_id) REFERENCES public.letters(id) ON DELETE CASCADE;


--
-- Name: letter_shares letter_shares_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_shares
    ADD CONSTRAINT letter_shares_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: letter_shares letter_shares_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_shares
    ADD CONSTRAINT letter_shares_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: letter_shares letter_shares_letter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letter_shares
    ADD CONSTRAINT letter_shares_letter_id_fkey FOREIGN KEY (letter_id) REFERENCES public.letters(id) ON DELETE CASCADE;


--
-- Name: letters letters_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letters
    ADD CONSTRAINT letters_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: letters letters_drafter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letters
    ADD CONSTRAINT letters_drafter_id_fkey FOREIGN KEY (drafter_id) REFERENCES public.users(id);


--
-- Name: letters letters_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letters
    ADD CONSTRAINT letters_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: letters letters_pdf_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letters
    ADD CONSTRAINT letters_pdf_file_id_fkey FOREIGN KEY (pdf_file_id) REFERENCES public.files(id);


--
-- Name: letters letters_signer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.letters
    ADD CONSTRAINT letters_signer_id_fkey FOREIGN KEY (signer_id) REFERENCES public.users(id);


--
-- Name: mail_accounts mail_accounts_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: mail_accounts mail_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: mail_drafts mail_drafts_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.mail_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_drafts mail_drafts_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: mail_drafts mail_drafts_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: mail_drafts mail_drafts_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_drafts
    ADD CONSTRAINT mail_drafts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: mail_messages mail_messages_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.mail_accounts(id) ON DELETE CASCADE;


--
-- Name: mail_messages mail_messages_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: memo_counters memo_counters_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.memo_counters
    ADD CONSTRAINT memo_counters_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: memo_counters memo_counters_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.memo_counters
    ADD CONSTRAINT memo_counters_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: message_reads message_reads_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_reads
    ADD CONSTRAINT message_reads_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: message_reads message_reads_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_reads
    ADD CONSTRAINT message_reads_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.channels(id) ON DELETE CASCADE;


--
-- Name: message_reads message_reads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.message_reads
    ADD CONSTRAINT message_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: messages messages_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: messages messages_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.channels(id) ON DELETE CASCADE;


--
-- Name: messages messages_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id);


--
-- Name: messages messages_sender_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.users(id);


--
-- Name: note_shares note_shares_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.note_shares
    ADD CONSTRAINT note_shares_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: note_shares note_shares_note_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.note_shares
    ADD CONSTRAINT note_shares_note_id_fkey FOREIGN KEY (note_id) REFERENCES public.notes(id) ON DELETE CASCADE;


--
-- Name: note_shares note_shares_shared_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.note_shares
    ADD CONSTRAINT note_shares_shared_by_fkey FOREIGN KEY (shared_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: note_shares note_shares_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.note_shares
    ADD CONSTRAINT note_shares_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notes notes_appointment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_appointment_id_fkey FOREIGN KEY (appointment_id) REFERENCES public.appointments(id);


--
-- Name: notes notes_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: notes notes_edited_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_edited_by_fkey FOREIGN KEY (edited_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: notes notes_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notes
    ADD CONSTRAINT notes_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: notifications notifications_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: oauth_states oauth_states_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_states
    ADD CONSTRAINT oauth_states_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: oauth_states oauth_states_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_states
    ADD CONSTRAINT oauth_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: onboarding_imports onboarding_imports_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_imports
    ADD CONSTRAINT onboarding_imports_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: onboarding_imports onboarding_imports_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_imports
    ADD CONSTRAINT onboarding_imports_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: onboarding_imports onboarding_imports_welcome_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.onboarding_imports
    ADD CONSTRAINT onboarding_imports_welcome_file_id_fkey FOREIGN KEY (welcome_file_id) REFERENCES public.files(id) ON DELETE SET NULL;


--
-- Name: org_level_labels org_level_labels_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.org_level_labels
    ADD CONSTRAINT org_level_labels_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: org_units org_units_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.org_units
    ADD CONSTRAINT org_units_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: org_units org_units_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.org_units
    ADD CONSTRAINT org_units_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.org_units(id);


--
-- Name: people_settings people_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people_settings
    ADD CONSTRAINT people_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: people_settings people_settings_hr_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.people_settings
    ADD CONSTRAINT people_settings_hr_user_id_fkey FOREIGN KEY (hr_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: pms_evaluations pms_evaluations_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_evaluations
    ADD CONSTRAINT pms_evaluations_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: pms_evaluations pms_evaluations_manager_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_evaluations
    ADD CONSTRAINT pms_evaluations_manager_id_fkey FOREIGN KEY (manager_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: pms_evaluations pms_evaluations_reviewer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_evaluations
    ADD CONSTRAINT pms_evaluations_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: pms_evaluations pms_evaluations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_evaluations
    ADD CONSTRAINT pms_evaluations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: pms_position_kpis pms_position_kpis_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_position_kpis
    ADD CONSTRAINT pms_position_kpis_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: pms_position_kpis pms_position_kpis_kpi_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_position_kpis
    ADD CONSTRAINT pms_position_kpis_kpi_id_fkey FOREIGN KEY (kpi_id) REFERENCES public.kpi_definitions(id) ON DELETE CASCADE;


--
-- Name: pms_position_kpis pms_position_kpis_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_position_kpis
    ADD CONSTRAINT pms_position_kpis_position_id_fkey FOREIGN KEY (position_id) REFERENCES public.positions(id) ON DELETE CASCADE;


--
-- Name: pms_results pms_results_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_results
    ADD CONSTRAINT pms_results_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: pms_results pms_results_confirmed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_results
    ADD CONSTRAINT pms_results_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: pms_results pms_results_entered_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_results
    ADD CONSTRAINT pms_results_entered_by_fkey FOREIGN KEY (entered_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: pms_results pms_results_kpi_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_results
    ADD CONSTRAINT pms_results_kpi_id_fkey FOREIGN KEY (kpi_id) REFERENCES public.kpi_definitions(id) ON DELETE CASCADE;


--
-- Name: pms_results pms_results_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_results
    ADD CONSTRAINT pms_results_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: pms_settings pms_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_settings
    ADD CONSTRAINT pms_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: pms_targets pms_targets_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_targets
    ADD CONSTRAINT pms_targets_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: pms_targets pms_targets_kpi_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_targets
    ADD CONSTRAINT pms_targets_kpi_id_fkey FOREIGN KEY (kpi_id) REFERENCES public.kpi_definitions(id) ON DELETE CASCADE;


--
-- Name: pms_targets pms_targets_set_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_targets
    ADD CONSTRAINT pms_targets_set_by_fkey FOREIGN KEY (set_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: pms_targets pms_targets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pms_targets
    ADD CONSTRAINT pms_targets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: positions positions_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.positions
    ADD CONSTRAINT positions_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: project_members project_members_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: project_members project_members_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_members project_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_milestones project_milestones_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_milestones
    ADD CONSTRAINT project_milestones_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: project_milestones project_milestones_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_milestones
    ADD CONSTRAINT project_milestones_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_updates project_updates_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_updates
    ADD CONSTRAINT project_updates_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: project_updates project_updates_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_updates
    ADD CONSTRAINT project_updates_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_updates project_updates_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_updates
    ADD CONSTRAINT project_updates_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: projects projects_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: projects projects_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: projects projects_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id) ON DELETE SET NULL;


--
-- Name: projects projects_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: refresh_tokens refresh_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.refresh_tokens
    ADD CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: report_occurrences report_occurrences_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_occurrences
    ADD CONSTRAINT report_occurrences_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: report_occurrences report_occurrences_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_occurrences
    ADD CONSTRAINT report_occurrences_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id);


--
-- Name: report_occurrences report_occurrences_schedule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_occurrences
    ADD CONSTRAINT report_occurrences_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES public.report_schedules(id) ON DELETE CASCADE;


--
-- Name: report_occurrences report_occurrences_submitted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_occurrences
    ADD CONSTRAINT report_occurrences_submitted_by_fkey FOREIGN KEY (submitted_by) REFERENCES public.users(id);


--
-- Name: report_schedules report_schedules_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_schedules
    ADD CONSTRAINT report_schedules_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: report_schedules report_schedules_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_schedules
    ADD CONSTRAINT report_schedules_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id);


--
-- Name: role_labels role_labels_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_labels
    ADD CONSTRAINT role_labels_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: signer_profiles signer_profiles_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signer_profiles
    ADD CONSTRAINT signer_profiles_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: signer_profiles signer_profiles_letterhead_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signer_profiles
    ADD CONSTRAINT signer_profiles_letterhead_file_id_fkey FOREIGN KEY (letterhead_file_id) REFERENCES public.files(id);


--
-- Name: signer_profiles signer_profiles_signature_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signer_profiles
    ADD CONSTRAINT signer_profiles_signature_file_id_fkey FOREIGN KEY (signature_file_id) REFERENCES public.files(id);


--
-- Name: signer_profiles signer_profiles_stamp_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signer_profiles
    ADD CONSTRAINT signer_profiles_stamp_file_id_fkey FOREIGN KEY (stamp_file_id) REFERENCES public.files(id);


--
-- Name: signer_profiles signer_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.signer_profiles
    ADD CONSTRAINT signer_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: staff_records staff_records_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_records
    ADD CONSTRAINT staff_records_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: staff_records staff_records_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_records
    ADD CONSTRAINT staff_records_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: staff_records staff_records_employee_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_records
    ADD CONSTRAINT staff_records_employee_user_id_fkey FOREIGN KEY (employee_user_id) REFERENCES public.users(id);


--
-- Name: staff_records staff_records_evidence_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_records
    ADD CONSTRAINT staff_records_evidence_file_id_fkey FOREIGN KEY (evidence_file_id) REFERENCES public.files(id);


--
-- Name: task_comments task_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comments
    ADD CONSTRAINT task_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: task_comments task_comments_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comments
    ADD CONSTRAINT task_comments_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: task_comments task_comments_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comments
    ADD CONSTRAINT task_comments_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id);


--
-- Name: task_comments task_comments_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_comments
    ADD CONSTRAINT task_comments_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id) ON DELETE CASCADE;


--
-- Name: tasks tasks_assignee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_assignee_id_fkey FOREIGN KEY (assignee_id) REFERENCES public.users(id);


--
-- Name: tasks tasks_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: tasks tasks_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: tasks tasks_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: upload_mappings upload_mappings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.upload_mappings
    ADD CONSTRAINT upload_mappings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: uploads uploads_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uploads
    ADD CONSTRAINT uploads_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: uploads uploads_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uploads
    ADD CONSTRAINT uploads_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.files(id);


--
-- Name: uploads uploads_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uploads
    ADD CONSTRAINT uploads_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id);


--
-- Name: user_settings user_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_settings
    ADD CONSTRAINT user_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: users users_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: users users_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_position_id_fkey FOREIGN KEY (position_id) REFERENCES public.positions(id) ON DELETE SET NULL;


--
-- Name: visit_answers visit_answers_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_answers
    ADD CONSTRAINT visit_answers_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: visit_answers visit_answers_photo_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_answers
    ADD CONSTRAINT visit_answers_photo_file_id_fkey FOREIGN KEY (photo_file_id) REFERENCES public.files(id);


--
-- Name: visit_answers visit_answers_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visit_answers
    ADD CONSTRAINT visit_answers_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.visits(id) ON DELETE CASCADE;


--
-- Name: visitor_case_types visitor_case_types_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_case_types
    ADD CONSTRAINT visitor_case_types_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: visitor_settings visitor_settings_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_settings
    ADD CONSTRAINT visitor_settings_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: visitor_visits visitor_visits_appointment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_appointment_id_fkey FOREIGN KEY (appointment_id) REFERENCES public.appointments(id) ON DELETE SET NULL;


--
-- Name: visitor_visits visitor_visits_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id) ON DELETE CASCADE;


--
-- Name: visitor_visits visitor_visits_case_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_case_type_id_fkey FOREIGN KEY (case_type_id) REFERENCES public.visitor_case_types(id) ON DELETE SET NULL;


--
-- Name: visitor_visits visitor_visits_handled_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_handled_by_fkey FOREIGN KEY (handled_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: visitor_visits visitor_visits_host_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_host_id_fkey FOREIGN KEY (host_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: visitor_visits visitor_visits_redirected_to_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_redirected_to_fkey FOREIGN KEY (redirected_to) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: visitor_visits visitor_visits_registered_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_registered_by_fkey FOREIGN KEY (registered_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: visitor_visits visitor_visits_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visitor_visits
    ADD CONSTRAINT visitor_visits_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES public.org_units(id) ON DELETE SET NULL;


--
-- Name: visits visits_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: visits visits_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: visits visits_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.checklist_templates(id);


--
-- Name: visits visits_visitor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.visits
    ADD CONSTRAINT visits_visitor_id_fkey FOREIGN KEY (visitor_id) REFERENCES public.users(id);


--
-- Name: watchlist_loans watchlist_loans_bank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.watchlist_loans
    ADD CONSTRAINT watchlist_loans_bank_id_fkey FOREIGN KEY (bank_id) REFERENCES public.banks(id);


--
-- Name: watchlist_loans watchlist_loans_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.watchlist_loans
    ADD CONSTRAINT watchlist_loans_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: watchlist_loans watchlist_loans_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.watchlist_loans
    ADD CONSTRAINT watchlist_loans_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.org_units(id);


--
-- Name: watchlist_loans watchlist_loans_upload_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.watchlist_loans
    ADD CONSTRAINT watchlist_loans_upload_id_fkey FOREIGN KEY (upload_id) REFERENCES public.uploads(id);


--
-- Name: ai_connections; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_connections ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_policy; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_policy ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ai_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: appointments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;

--
-- Name: approval_files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.approval_files ENABLE ROW LEVEL SECURITY;

--
-- Name: approval_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: approval_steps; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.approval_steps ENABLE ROW LEVEL SECURITY;

--
-- Name: approval_types; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.approval_types ENABLE ROW LEVEL SECURITY;

--
-- Name: asset_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: asset_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_events ENABLE ROW LEVEL SECURITY;

--
-- Name: asset_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.asset_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: assets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;

--
-- Name: assistant_links; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.assistant_links ENABLE ROW LEVEL SECURITY;

--
-- Name: attendance; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;

--
-- Name: audit_findings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.audit_findings ENABLE ROW LEVEL SECURITY;

--
-- Name: audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: bank_modules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bank_modules ENABLE ROW LEVEL SECURITY;

--
-- Name: banks bank_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bank_read ON public.banks FOR SELECT USING (public.app_bank_ok(id));


--
-- Name: banks bank_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bank_write ON public.banks USING ((current_setting('app.is_platform'::text, true) = 'on'::text)) WITH CHECK ((current_setting('app.is_platform'::text, true) = 'on'::text));


--
-- Name: banks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.banks ENABLE ROW LEVEL SECURITY;

--
-- Name: broadcast_deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.broadcast_deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: broadcasts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.broadcasts ENABLE ROW LEVEL SECURITY;

--
-- Name: budget_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.budget_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: budget_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.budget_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: case_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.case_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: case_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.case_events ENABLE ROW LEVEL SECURITY;

--
-- Name: cases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cases ENABLE ROW LEVEL SECURITY;

--
-- Name: channels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;

--
-- Name: checklist_templates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.checklist_templates ENABLE ROW LEVEL SECURITY;

--
-- Name: complaint_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.complaint_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: contacts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;

--
-- Name: directives; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.directives ENABLE ROW LEVEL SECURITY;

--
-- Name: document_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: document_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: document_types; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_types ENABLE ROW LEVEL SECURITY;

--
-- Name: document_versions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_versions ENABLE ROW LEVEL SECURITY;

--
-- Name: documents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

--
-- Name: employee_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.employee_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: expense_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: expenses; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

--
-- Name: feedback; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

--
-- Name: files; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;

--
-- Name: guide_pages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.guide_pages ENABLE ROW LEVEL SECURITY;

--
-- Name: guide_state; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.guide_state ENABLE ROW LEVEL SECURITY;

--
-- Name: idempotency_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: integrations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.integrations ENABLE ROW LEVEL SECURITY;

--
-- Name: jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: kb_articles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kb_articles ENABLE ROW LEVEL SECURITY;

--
-- Name: kb_feedback; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kb_feedback ENABLE ROW LEVEL SECURITY;

--
-- Name: kb_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kb_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: kb_topics; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kb_topics ENABLE ROW LEVEL SECURITY;

--
-- Name: kb_views; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kb_views ENABLE ROW LEVEL SECURITY;

--
-- Name: key_customers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.key_customers ENABLE ROW LEVEL SECURITY;

--
-- Name: kpi_definitions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kpi_definitions ENABLE ROW LEVEL SECURITY;

--
-- Name: kpi_values; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kpi_values ENABLE ROW LEVEL SECURITY;

--
-- Name: label_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.label_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: leave_adjustments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.leave_adjustments ENABLE ROW LEVEL SECURITY;

--
-- Name: leave_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: leave_types; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;

--
-- Name: letter_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.letter_events ENABLE ROW LEVEL SECURITY;

--
-- Name: letter_shares; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.letter_shares ENABLE ROW LEVEL SECURITY;

--
-- Name: letters; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.letters ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_drafts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_drafts ENABLE ROW LEVEL SECURITY;

--
-- Name: mail_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.mail_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: memo_counters; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.memo_counters ENABLE ROW LEVEL SECURITY;

--
-- Name: message_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.message_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

--
-- Name: note_shares; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.note_shares ENABLE ROW LEVEL SECURITY;

--
-- Name: notes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: oauth_states; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.oauth_states ENABLE ROW LEVEL SECURITY;

--
-- Name: onboarding_imports; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.onboarding_imports ENABLE ROW LEVEL SECURITY;

--
-- Name: org_level_labels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.org_level_labels ENABLE ROW LEVEL SECURITY;

--
-- Name: org_units; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.org_units ENABLE ROW LEVEL SECURITY;

--
-- Name: people_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.people_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: pms_evaluations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pms_evaluations ENABLE ROW LEVEL SECURITY;

--
-- Name: pms_position_kpis; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pms_position_kpis ENABLE ROW LEVEL SECURITY;

--
-- Name: pms_results; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pms_results ENABLE ROW LEVEL SECURITY;

--
-- Name: pms_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pms_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: pms_targets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pms_targets ENABLE ROW LEVEL SECURITY;

--
-- Name: positions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.positions ENABLE ROW LEVEL SECURITY;

--
-- Name: project_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;

--
-- Name: project_milestones; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_milestones ENABLE ROW LEVEL SECURITY;

--
-- Name: project_updates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.project_updates ENABLE ROW LEVEL SECURITY;

--
-- Name: projects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

--
-- Name: report_occurrences; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.report_occurrences ENABLE ROW LEVEL SECURITY;

--
-- Name: report_schedules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.report_schedules ENABLE ROW LEVEL SECURITY;

--
-- Name: role_labels; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.role_labels ENABLE ROW LEVEL SECURITY;

--
-- Name: signer_profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.signer_profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_records; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_records ENABLE ROW LEVEL SECURITY;

--
-- Name: task_comments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;

--
-- Name: tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: ai_connections tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.ai_connections USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: ai_policy tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.ai_policy USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: ai_requests tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.ai_requests USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: appointments tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.appointments USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: approval_files tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.approval_files USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: approval_requests tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.approval_requests USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: approval_steps tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.approval_steps USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: approval_types tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.approval_types USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: asset_categories tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.asset_categories USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: asset_events tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.asset_events USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: asset_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.asset_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: assets tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.assets USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: assistant_links tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.assistant_links USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: attendance tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.attendance USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: audit_findings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.audit_findings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: audit_log tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.audit_log USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: bank_modules tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.bank_modules USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: broadcast_deliveries tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.broadcast_deliveries USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: broadcasts tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.broadcasts USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: budget_lines tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.budget_lines USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: budget_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.budget_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: case_categories tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.case_categories USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: case_events tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.case_events USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: cases tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.cases USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: channels tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.channels USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: checklist_templates tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.checklist_templates USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: complaint_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.complaint_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: contacts tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.contacts USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: directives tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.directives USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: document_reads tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.document_reads USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: document_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.document_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: document_types tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.document_types USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: document_versions tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.document_versions USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: documents tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.documents USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: employee_profiles tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.employee_profiles USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: expense_categories tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.expense_categories USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: expenses tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.expenses USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: feedback tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.feedback USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: files tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.files USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: guide_pages tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.guide_pages USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: guide_state tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.guide_state USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: idempotency_keys tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.idempotency_keys USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: integrations tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.integrations USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: jobs tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.jobs USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: kb_articles tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.kb_articles USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: kb_feedback tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.kb_feedback USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: kb_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.kb_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: kb_topics tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.kb_topics USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: kb_views tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.kb_views USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: key_customers tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.key_customers USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: kpi_definitions tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.kpi_definitions USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: kpi_values tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.kpi_values USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: label_requests tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.label_requests USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: leave_adjustments tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.leave_adjustments USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: leave_requests tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.leave_requests USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: leave_types tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.leave_types USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: letter_events tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.letter_events USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: letter_shares tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.letter_shares USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: letters tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.letters USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: mail_accounts tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.mail_accounts USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: mail_drafts tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.mail_drafts USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: mail_messages tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.mail_messages USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: memo_counters tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.memo_counters USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: message_reads tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.message_reads USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: messages tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.messages USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: note_shares tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.note_shares USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: notes tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.notes USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: notifications tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.notifications USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: oauth_states tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.oauth_states USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: onboarding_imports tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.onboarding_imports USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: org_level_labels tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.org_level_labels USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: org_units tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.org_units USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: people_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.people_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: pms_evaluations tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.pms_evaluations USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: pms_position_kpis tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.pms_position_kpis USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: pms_results tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.pms_results USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: pms_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.pms_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: pms_targets tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.pms_targets USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: positions tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.positions USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: project_members tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.project_members USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: project_milestones tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.project_milestones USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: project_updates tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.project_updates USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: projects tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.projects USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: report_occurrences tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.report_occurrences USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: report_schedules tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.report_schedules USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: role_labels tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.role_labels USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: signer_profiles tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.signer_profiles USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: staff_records tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.staff_records USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: task_comments tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.task_comments USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: tasks tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.tasks USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: upload_mappings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.upload_mappings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: uploads tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.uploads USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: users tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.users USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: visit_answers tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.visit_answers USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: visitor_case_types tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.visitor_case_types USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: visitor_settings tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.visitor_settings USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: visitor_visits tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.visitor_visits USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: visits tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.visits USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: watchlist_loans tenant_isolation; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_isolation ON public.watchlist_loans USING (public.app_bank_ok(bank_id)) WITH CHECK (public.app_bank_ok(bank_id));


--
-- Name: upload_mappings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.upload_mappings ENABLE ROW LEVEL SECURITY;

--
-- Name: uploads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.uploads ENABLE ROW LEVEL SECURITY;

--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- Name: visit_answers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visit_answers ENABLE ROW LEVEL SECURITY;

--
-- Name: visitor_case_types; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visitor_case_types ENABLE ROW LEVEL SECURITY;

--
-- Name: visitor_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visitor_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: visitor_visits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visitor_visits ENABLE ROW LEVEL SECURITY;

--
-- Name: visits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;

--
-- Name: watchlist_loans; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.watchlist_loans ENABLE ROW LEVEL SECURITY;

--
-- PostgreSQL database dump complete
--

\unrestrict uBtHe3CPI0N9k9G4MnaM9ABCbdozbD96ccnf85r27alReaUJf56pvF1IfQlf0cw

