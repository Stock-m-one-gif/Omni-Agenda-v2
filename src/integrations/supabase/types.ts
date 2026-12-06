export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      activity_logs: {
        Row: {
          action: string
          agenda_id: string | null
          category: string
          created_at: string
          description: string | null
          event_type: string | null
          id: string
          metadata: Json | null
          related_id: string | null
          title: string
          user_id: string
        }
        Insert: {
          action: string
          agenda_id?: string | null
          category: string
          created_at?: string
          description?: string | null
          event_type?: string | null
          id?: string
          metadata?: Json | null
          related_id?: string | null
          title: string
          user_id: string
        }
        Update: {
          action?: string
          agenda_id?: string | null
          category?: string
          created_at?: string
          description?: string | null
          event_type?: string | null
          id?: string
          metadata?: Json | null
          related_id?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_audit_logs: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          details: Json | null
          id: string
          target_id: string | null
          target_type: string | null
        }
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          details?: Json | null
          id?: string
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          details?: Json | null
          id?: string
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      agenda_permissions: {
        Row: {
          agenda_id: string
          created_at: string
          email: string | null
          granted_by: string | null
          id: string
          organization_id: string
          permissions: string[]
          team_id: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          agenda_id: string
          created_at?: string
          email?: string | null
          granted_by?: string | null
          id?: string
          organization_id: string
          permissions?: string[]
          team_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          agenda_id?: string
          created_at?: string
          email?: string | null
          granted_by?: string | null
          id?: string
          organization_id?: string
          permissions?: string[]
          team_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agenda_permissions_agenda_id_fkey"
            columns: ["agenda_id"]
            isOneToOne: false
            referencedRelation: "agendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_permissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agenda_permissions_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      agendas: {
        Row: {
          color: string
          created_at: string
          description: string | null
          icon: string
          id: string
          is_shared: boolean
          name: string
          organization_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          color?: string
          created_at?: string
          description?: string | null
          icon?: string
          id?: string
          is_shared?: boolean
          name: string
          organization_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          color?: string
          created_at?: string
          description?: string | null
          icon?: string
          id?: string
          is_shared?: boolean
          name?: string
          organization_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agendas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_transactions: {
        Row: {
          amount_cents: number
          billing_cycle: Database["public"]["Enums"]["billing_cycle"] | null
          created_at: string
          currency: string
          description: string | null
          failure_reason: string | null
          id: string
          invoice_url: string | null
          occurred_at: string
          plan: Database["public"]["Enums"]["app_plan"] | null
          provider: string
          provider_invoice_id: string | null
          provider_payment_id: string | null
          status: string
          subscription_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_cents?: number
          billing_cycle?: Database["public"]["Enums"]["billing_cycle"] | null
          created_at?: string
          currency?: string
          description?: string | null
          failure_reason?: string | null
          id?: string
          invoice_url?: string | null
          occurred_at?: string
          plan?: Database["public"]["Enums"]["app_plan"] | null
          provider: string
          provider_invoice_id?: string | null
          provider_payment_id?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_cents?: number
          billing_cycle?: Database["public"]["Enums"]["billing_cycle"] | null
          created_at?: string
          currency?: string
          description?: string | null
          failure_reason?: string | null
          id?: string
          invoice_url?: string | null
          occurred_at?: string
          plan?: Database["public"]["Enums"]["app_plan"] | null
          provider?: string
          provider_invoice_id?: string | null
          provider_payment_id?: string | null
          status?: string
          subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_transactions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_webhook_events: {
        Row: {
          attempt_count: number
          created_at: string
          error: string | null
          event_id: string
          event_type: string
          id: string
          locked_at: string | null
          payload: Json | null
          processed_at: string | null
          provider: string
          status: string
        }
        Insert: {
          attempt_count?: number
          created_at?: string
          error?: string | null
          event_id: string
          event_type: string
          id?: string
          locked_at?: string | null
          payload?: Json | null
          processed_at?: string | null
          provider: string
          status?: string
        }
        Update: {
          created_at?: string
          error?: string | null
          event_id?: string
          event_type?: string
          id?: string
          locked_at?: string | null
          payload?: Json | null
          processed_at?: string | null
          provider?: string
          status?: string
        }
        Relationships: []
      }
      email_outbox: {
        Row: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          id: string
          kind: string
          last_error: string | null
          notification_id: string | null
          payload: Json
          scheduled_for: string
          sent_at: string | null
          to_email: string
          user_id: string | null
        }
        Insert: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind: string
          last_error?: string | null
          notification_id?: string | null
          payload?: Json
          scheduled_for?: string
          sent_at?: string | null
          to_email: string
          user_id?: string | null
        }
        Update: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          notification_id?: string | null
          payload?: Json
          scheduled_for?: string
          sent_at?: string | null
          to_email?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_outbox_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          agenda_id: string
          amount: number | null
          assigned_at: string | null
          assigned_by: string | null
          assigned_to: string | null
          completed_at: string | null
          created_at: string
          date: string
          description: string | null
          id: string
          organization_id: string | null
          priority: string
          status: string
          time: string | null
          title: string
          type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          agenda_id: string
          amount?: number | null
          assigned_at?: string | null
          assigned_by?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          date: string
          description?: string | null
          id?: string
          organization_id?: string | null
          priority?: string
          status?: string
          time?: string | null
          title: string
          type?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agenda_id?: string
          amount?: number | null
          assigned_at?: string | null
          assigned_by?: string | null
          assigned_to?: string | null
          completed_at?: string | null
          created_at?: string
          date?: string
          description?: string | null
          id?: string
          organization_id?: string | null
          priority?: string
          status?: string
          time?: string | null
          title?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_agenda_id_fkey"
            columns: ["agenda_id"]
            isOneToOne: false
            referencedRelation: "agendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          dedupe_key: string | null
          delivered_at: string | null
          delivery_attempts: number
          delivery_error: string | null
          event_id: string | null
          fire_at: string
          id: string
          kind: string
          read_at: string | null
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          delivered_at?: string | null
          delivery_attempts?: number
          delivery_error?: string | null
          event_id?: string | null
          fire_at?: string
          id?: string
          kind?: string
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          dedupe_key?: string | null
          delivered_at?: string | null
          delivery_attempts?: number
          delivery_error?: string | null
          event_id?: string | null
          fire_at?: string
          id?: string
          kind?: string
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_activity_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          metadata: Json | null
          organization_id: string
          target_id: string | null
          target_type: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: Json | null
          organization_id: string
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metadata?: Json | null
          organization_id?: string
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_activity_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          email: string | null
          id: string
          invited_at: string | null
          invited_by: string | null
          joined_at: string | null
          organization_id: string
          role: Database["public"]["Enums"]["org_role"]
          status: Database["public"]["Enums"]["org_member_status"]
          updated_at: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          id?: string
          invited_at?: string | null
          invited_by?: string | null
          joined_at?: string | null
          organization_id: string
          role?: Database["public"]["Enums"]["org_role"]
          status?: Database["public"]["Enums"]["org_member_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          invited_at?: string | null
          invited_by?: string | null
          joined_at?: string | null
          organization_id?: string
          role?: Database["public"]["Enums"]["org_role"]
          status?: Database["public"]["Enums"]["org_member_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          owner_id: string
          slug: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          owner_id: string
          slug?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          owner_id?: string
          slug?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      platform_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["platform_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["platform_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["platform_role"]
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          dark_mode: boolean
          default_density: string
          default_view: string
          display_name: string | null
          id: string
          notification_lead_times: number[]
          notifications_enabled: boolean
          timezone: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          dark_mode?: boolean
          default_density?: string
          default_view?: string
          display_name?: string | null
          id: string
          notification_lead_times?: number[]
          notifications_enabled?: boolean
          timezone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dark_mode?: boolean
          default_density?: string
          default_view?: string
          display_name?: string | null
          id?: string
          notification_lead_times?: number[]
          notifications_enabled?: boolean
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      promo_code_redemptions: {
        Row: {
          created_at: string
          discount_applied_cents: number | null
          id: string
          metadata: Json | null
          plan: Database["public"]["Enums"]["app_plan"] | null
          promo_code_id: string
          subscription_id: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          discount_applied_cents?: number | null
          id?: string
          metadata?: Json | null
          plan?: Database["public"]["Enums"]["app_plan"] | null
          promo_code_id: string
          subscription_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          discount_applied_cents?: number | null
          id?: string
          metadata?: Json | null
          plan?: Database["public"]["Enums"]["app_plan"] | null
          promo_code_id?: string
          subscription_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_code_redemptions_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_code_redemptions_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_codes: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          discount_type: Database["public"]["Enums"]["discount_type"]
          discount_value: number
          duration_months: number | null
          expires_at: string | null
          id: string
          max_uses: number | null
          max_uses_per_user: number
          min_amount_cents: number
          new_users_only: boolean
          starts_at: string | null
          target_plan: Database["public"]["Enums"]["app_plan"]
          updated_at: string
          uses_count: number
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_type?: Database["public"]["Enums"]["discount_type"]
          discount_value?: number
          duration_months?: number | null
          expires_at?: string | null
          id?: string
          max_uses?: number | null
          max_uses_per_user?: number
          min_amount_cents?: number
          new_users_only?: boolean
          starts_at?: string | null
          target_plan?: Database["public"]["Enums"]["app_plan"]
          updated_at?: string
          uses_count?: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          discount_type?: Database["public"]["Enums"]["discount_type"]
          discount_value?: number
          duration_months?: number | null
          expires_at?: string | null
          id?: string
          max_uses?: number | null
          max_uses_per_user?: number
          min_amount_cents?: number
          new_users_only?: boolean
          starts_at?: string | null
          target_plan?: Database["public"]["Enums"]["app_plan"]
          updated_at?: string
          uses_count?: number
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          failure_count: number
          id: string
          last_success_at: string | null
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      subscription_events: {
        Row: {
          created_at: string
          event_type: string
          from_plan: Database["public"]["Enums"]["app_plan"] | null
          id: string
          metadata: Json | null
          provider: string | null
          subscription_id: string | null
          to_plan: Database["public"]["Enums"]["app_plan"] | null
          user_id: string
        }
        Insert: {
          created_at?: string
          event_type: string
          from_plan?: Database["public"]["Enums"]["app_plan"] | null
          id?: string
          metadata?: Json | null
          provider?: string | null
          subscription_id?: string | null
          to_plan?: Database["public"]["Enums"]["app_plan"] | null
          user_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          from_plan?: Database["public"]["Enums"]["app_plan"] | null
          id?: string
          metadata?: Json | null
          provider?: string | null
          subscription_id?: string | null
          to_plan?: Database["public"]["Enums"]["app_plan"] | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_events_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          billing_cycle: Database["public"]["Enums"]["billing_cycle"] | null
          cancel_at_period_end: boolean
          canceled_at: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          ended_at: string | null
          id: string
          plan: Database["public"]["Enums"]["app_plan"]
          past_due_since: string | null
          provider: string | null
          provider_customer_id: string | null
          provider_subscription_id: string | null
          seats: number
          started_at: string
          status: Database["public"]["Enums"]["subscription_status"]
          trial_end: string | null
          trial_start: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          billing_cycle?: Database["public"]["Enums"]["billing_cycle"] | null
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          ended_at?: string | null
          id?: string
          plan?: Database["public"]["Enums"]["app_plan"]
          past_due_since?: string | null
          provider?: string | null
          provider_customer_id?: string | null
          provider_subscription_id?: string | null
          seats?: number
          started_at?: string
          status?: Database["public"]["Enums"]["subscription_status"]
          trial_end?: string | null
          trial_start?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          billing_cycle?: Database["public"]["Enums"]["billing_cycle"] | null
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          ended_at?: string | null
          id?: string
          plan?: Database["public"]["Enums"]["app_plan"]
          past_due_since?: string | null
          provider?: string | null
          provider_customer_id?: string | null
          provider_subscription_id?: string | null
          seats?: number
          started_at?: string
          status?: Database["public"]["Enums"]["subscription_status"]
          trial_end?: string | null
          trial_start?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      team_members: {
        Row: {
          created_at: string
          email: string | null
          id: string
          member_id: string | null
          organization_id: string
          role: string
          team_id: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          email?: string | null
          id?: string
          member_id?: string | null
          organization_id: string
          role?: string
          team_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          id?: string
          member_id?: string | null
          organization_id?: string
          role?: string
          team_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "team_members_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "organization_members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          organization_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_delete_promo_code: { Args: { _id: string }; Returns: undefined }
      admin_list_business_accounts: {
        Args: { _limit?: number; _offset?: number; _search?: string }
        Returns: Json
      }
      admin_list_payments: {
        Args: {
          _from?: string
          _limit?: number
          _offset?: number
          _plan?: string
          _provider?: string
          _search?: string
          _status?: string
          _to?: string
        }
        Returns: Json
      }
      admin_list_promo_codes: {
        Args: { _limit?: number; _offset?: number; _search?: string }
        Returns: Json
      }
      admin_list_subscriptions: {
        Args: {
          _limit?: number
          _offset?: number
          _plan?: string
          _search?: string
          _status?: string
        }
        Returns: Json
      }
      admin_list_users: {
        Args: {
          _limit?: number
          _offset?: number
          _plan?: string
          _search?: string
          _sort?: string
          _status?: string
        }
        Returns: Json
      }
      admin_log_action: {
        Args: {
          _action: string
          _details?: Json
          _target_id?: string
          _target_type?: string
        }
        Returns: undefined
      }
      admin_overview: { Args: never; Returns: Json }
      admin_promo_redemptions: { Args: { _promo_id: string }; Returns: Json }
      admin_revenue_analytics: { Args: { _months?: number }; Returns: Json }
      admin_set_promo_active: {
        Args: { _active: boolean; _id: string }
        Returns: undefined
      }
      admin_system_activity: {
        Args: { _limit?: number; _offset?: number; _source?: string }
        Returns: Json
      }
      admin_upsert_promo_code: {
        Args: { _payload: Json }
        Returns: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          description: string | null
          discount_type: Database["public"]["Enums"]["discount_type"]
          discount_value: number
          duration_months: number | null
          expires_at: string | null
          id: string
          max_uses: number | null
          max_uses_per_user: number
          min_amount_cents: number
          new_users_only: boolean
          starts_at: string | null
          target_plan: Database["public"]["Enums"]["app_plan"]
          updated_at: string
          uses_count: number
        }
        SetofOptions: {
          from: "*"
          to: "promo_codes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_user_detail: { Args: { _user_id: string }; Returns: Json }
      assert_admin: { Args: never; Returns: undefined }
      billing_metrics: { Args: never; Returns: Json }
      can_view_agenda: {
        Args: { _agenda: string; _user: string }
        Returns: boolean
      }
      claim_org_invitations: { Args: never; Returns: number }
      billing_seat_capacity: {
        Args: { _owner: string }
        Returns: { plan: string; seat_limit: number | null }[]
      }
      billing_seat_usage: {
        Args: { _owner: string; _exclude?: string | null }
        Returns: number
      }
      org_seat_usage: {
        Args: { _org: string }
        Returns: Json
      }
      claim_billing_webhook_event: {
        Args: { _event_id: string; _event_type: string; _payload: Json; _provider: string }
        Returns: boolean
      }
      current_plan: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_plan"]
      }
      event_type_category: { Args: { _type: string }; Returns: string }
      expire_finished_trials: { Args: never; Returns: number }
      has_agenda_perm: {
        Args: { _agenda: string; _perm: string; _user: string }
        Returns: boolean
      }
      has_event_perm: {
        Args: {
          _action: string
          _agenda: string
          _assigned: string
          _owner: string
          _type: string
          _user: string
        }
        Returns: boolean
      }
      has_org_min_role: {
        Args: {
          _min: Database["public"]["Enums"]["org_role"]
          _org: string
          _user: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_org_member: { Args: { _org: string; _user: string }; Returns: boolean }
      is_platform_owner: { Args: { _user_id: string }; Returns: boolean }
      is_valid_timezone: { Args: { _tz: string }; Returns: boolean }
      my_agenda_permissions: { Args: { _agenda: string }; Returns: string[] }
      org_role_of: {
        Args: { _org: string; _user: string }
        Returns: Database["public"]["Enums"]["org_role"]
      }
      org_role_rank: {
        Args: { _role: Database["public"]["Enums"]["org_role"] }
        Returns: number
      }
      org_team_analytics: { Args: { _org: string }; Returns: Json }
      perm_module_for_type: { Args: { _type: string }; Returns: string }
      perm_satisfied: {
        Args: { _perm: string; _perms: string[] }
        Returns: boolean
      }
      plan_agenda_limit: {
        Args: { _plan: Database["public"]["Enums"]["app_plan"] }
        Returns: number
      }
      queue_due_reminders: {
        Args: { _lookback_minutes?: number }
        Returns: number
      }
      queue_org_invite_email: {
        Args: { _email: string; _organization_id: string; _role: string }
        Returns: boolean
      }
      queue_reminder_emails: {
        Args: { _max_age_minutes?: number }
        Returns: number
      }
      redeem_promo_code: {
        Args: {
          _amount_cents?: number
          _code: string
          _plan: Database["public"]["Enums"]["app_plan"]
        }
        Returns: Json
      }
      share_existing_agendas: {
        Args: { _agenda_ids: string[]; _org: string }
        Returns: {
          agenda_id: string
          reason: string
          shared: boolean
        }[]
      }
      start_pro_trial: {
        Args: never
        Returns: {
          billing_cycle: Database["public"]["Enums"]["billing_cycle"] | null
          cancel_at_period_end: boolean
          canceled_at: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          ended_at: string | null
          id: string
          plan: Database["public"]["Enums"]["app_plan"]
          provider: string | null
          provider_customer_id: string | null
          provider_subscription_id: string | null
          seats: number
          started_at: string
          status: Database["public"]["Enums"]["subscription_status"]
          trial_end: string | null
          trial_start: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "subscriptions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      trigger_email_dispatch: { Args: never; Returns: undefined }
      unshare_agenda: { Args: { _agenda_id: string }; Returns: boolean }
      validate_promo_code: {
        Args: { _code: string; _plan: Database["public"]["Enums"]["app_plan"] }
        Returns: Json
      }
    }
    Enums: {
      app_plan: "free" | "pro" | "business"
      app_role: "admin" | "moderator" | "user"
      billing_cycle: "monthly" | "yearly"
      discount_type: "percent" | "fixed"
      org_member_status: "active" | "invited" | "removed"
      org_role: "owner" | "admin" | "manager" | "member"
      platform_role: "platform_owner" | "support"
      subscription_status:
        | "active"
        | "trialing"
        | "canceled"
        | "past_due"
        | "expired"
        | "incomplete"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_plan: ["free", "pro", "business"],
      app_role: ["admin", "moderator", "user"],
      billing_cycle: ["monthly", "yearly"],
      discount_type: ["percent", "fixed"],
      org_member_status: ["active", "invited", "removed"],
      org_role: ["owner", "admin", "manager", "member"],
      platform_role: ["platform_owner", "support"],
      subscription_status: [
        "active",
        "trialing",
        "canceled",
        "past_due",
        "expired",
        "incomplete",
      ],
    },
  },
} as const
