// Database types for the `public` schema.
//
// Written by hand in the exact shape `supabase gen types typescript` emits,
// because neither a local stack (Docker) nor a linked project was available
// when the schema was created. Regenerate — and overwrite this file — with:
//
//   npm run gen:types          (from the linked hosted project)
//   npm run gen:types:local    (from `supabase start`)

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
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      api_usage: {
        Row: {
          created_at: string
          id: number
          route: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          route: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: never
          route?: string
          user_id?: string
        }
        Relationships: []
      }
      interview_sessions: {
        Row: {
          completed_at: string | null
          current_question: string
          grade: string | null
          id: string
          improvements: string[]
          mode: string
          occupation: string
          own_question: string | null
          probe_depth: number
          probe_id: string | null
          probe_name: string | null
          q_count: number
          question_source: string
          report: Json | null
          started_at: string
          status: string
          strengths: string[]
          summary: string | null
          take: number
          total_questions: number
          total_score: number | null
          total_takes: number
          updated_at: string
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          current_question: string
          grade?: string | null
          id?: string
          improvements?: string[]
          mode: string
          occupation: string
          own_question?: string | null
          probe_depth?: number
          probe_id?: string | null
          probe_name?: string | null
          q_count?: number
          question_source?: string
          report?: Json | null
          started_at?: string
          status?: string
          strengths?: string[]
          summary?: string | null
          take?: number
          total_questions: number
          total_score?: number | null
          total_takes?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          completed_at?: string | null
          current_question?: string
          grade?: string | null
          id?: string
          improvements?: string[]
          mode?: string
          occupation?: string
          own_question?: string | null
          probe_depth?: number
          probe_id?: string | null
          probe_name?: string | null
          q_count?: number
          question_source?: string
          report?: Json | null
          started_at?: string
          status?: string
          strengths?: string[]
          summary?: string | null
          take?: number
          total_questions?: number
          total_score?: number | null
          total_takes?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      interview_turns: {
        Row: {
          created_at: string
          feedback: Json | null
          filler_rate: number | null
          id: string
          probe_id: string | null
          probe_name: string | null
          question: string
          session_id: string
          take: number | null
          transcript: string
          turn_index: number
          updated_at: string
          user_id: string
          wpm: number
        }
        Insert: {
          created_at?: string
          feedback?: Json | null
          filler_rate?: number | null
          id?: string
          probe_id?: string | null
          probe_name?: string | null
          question: string
          session_id: string
          take?: number | null
          transcript: string
          turn_index: number
          updated_at?: string
          user_id?: string
          wpm: number
        }
        Update: {
          created_at?: string
          feedback?: Json | null
          filler_rate?: number | null
          id?: string
          probe_id?: string | null
          probe_name?: string | null
          question?: string
          session_id?: string
          take?: number | null
          transcript?: string
          turn_index?: number
          updated_at?: string
          user_id?: string
          wpm?: number
        }
        Relationships: [
          {
            foreignKeyName: "interview_turns_session_owner_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "interview_sessions"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      session_dimension_scores: {
        Row: {
          dimension: string
          note: string
          recorded_at: string
          score: number | null
          session_id: string
          user_id: string
        }
        Insert: {
          dimension: string
          note?: string
          recorded_at?: string
          score?: number | null
          session_id: string
          user_id?: string
        }
        Update: {
          dimension?: string
          note?: string
          recorded_at?: string
          score?: number | null
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_dimension_scores_session_owner_fkey"
            columns: ["session_id", "user_id"]
            isOneToOne: false
            referencedRelation: "interview_sessions"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      record_api_call: {
        Args: { p_route: string; p_window_seconds: number }
        Returns: number
      }
    }
    Enums: {
      [_ in never]: never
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

export const Constants = {
  public: {
    Enums: {},
  },
} as const
