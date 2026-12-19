export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "api_keys_vault_meta": {
                  Row: {
                    "connected_at": string,"created_at": string,"id": string,"is_paper": boolean,"key_label": string,"last4": string | null,"provider": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "connected_at"?: string,"created_at"?: string,"id"?: string,"is_paper"?: boolean,"key_label": string,"last4"?: string | null,"provider": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "connected_at"?: string,"created_at"?: string,"id"?: string,"is_paper"?: boolean,"key_label"?: string,"last4"?: string | null,"provider"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"assessment_runs": {
                  Row: {
                    "answers": NonNullable<Json>,"created_at": string,"decision": Database["public"]['Enums']["assessment_decision"],"id": string,"regime": NonNullable<Json>,"score_pct": number,"threshold_pct": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"decision": Database["public"]['Enums']["assessment_decision"],"id"?: string,"regime"?: NonNullable<Json>,"score_pct": number,"threshold_pct"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"created_at"?: string,"decision"?: Database["public"]['Enums']["assessment_decision"],"id"?: string,"regime"?: NonNullable<Json>,"score_pct"?: number,"threshold_pct"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor": string,"created_at": string,"entity": string,"entity_id": string | null,"id": string,"ip_hash": string | null,"metadata": NonNullable<Json>,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor"?: string,"created_at"?: string,"entity": string,"entity_id"?: string | null,"id"?: string,"ip_hash"?: string | null,"metadata"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor"?: string,"created_at"?: string,"entity"?: string,"entity_id"?: string | null,"id"?: string,"ip_hash"?: string | null,"metadata"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"audit_log_legacy_202610": {
                  Row: {
                    "action": string,"created_at": string,"id": string,"meta": NonNullable<Json>,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"created_at"?: string,"id"?: string,"meta"?: NonNullable<Json>,"user_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"created_at"?: string,"id"?: string,"meta"?: NonNullable<Json>,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"billing_events": {
                  Row: {
                    "created_at": string,"event_type": string,"id": string,"processed_at": string | null,"raw": NonNullable<Json>,"stripe_event_id": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_type": string,"id"?: string,"processed_at"?: string | null,"raw"?: NonNullable<Json>,"stripe_event_id": string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"event_type"?: string,"id"?: string,"processed_at"?: string | null,"raw"?: NonNullable<Json>,"stripe_event_id"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"billing_prefs": {
                  Row: {
                    "plan": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "plan"?: string,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "plan"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"bot_events": {
                  Row: {
                    "bot_id": string,"created_at": string,"event_type": string,"id": string,"metadata": NonNullable<Json>,"source": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bot_id": string,"created_at"?: string,"event_type": string,"id"?: string,"metadata"?: NonNullable<Json>,"source"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "bot_id"?: string,"created_at"?: string,"event_type"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"source"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bot_events_bot_id_fkey"
      columns: ["bot_id"]
isOneToOne: false
      referencedRelation: "bots"
      referencedColumns: ["id"]
    }
                  ]
                },"bot_events_legacy_202610": {
                  Row: {
                    "action": string,"bot_key": string,"created_at": string,"id": string,"payload": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"bot_key": string,"created_at"?: string,"id"?: string,"payload"?: NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "action"?: string,"bot_key"?: string,"created_at"?: string,"id"?: string,"payload"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"bots": {
                  Row: {
                    "created_at": string,"fired_count": number,"health": number,"id": string,"last_action": string,"last_fired_at": string | null,"name": string,"next_run_at": string | null,"pnl_gbp": number,"slug": string,"status": Database["public"]['Enums']["bot_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"fired_count"?: number,"health"?: number,"id"?: string,"last_action"?: string,"last_fired_at"?: string | null,"name": string,"next_run_at"?: string | null,"pnl_gbp"?: number,"slug": string,"status"?: Database["public"]['Enums']["bot_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"fired_count"?: number,"health"?: number,"id"?: string,"last_action"?: string,"last_fired_at"?: string | null,"name"?: string,"next_run_at"?: string | null,"pnl_gbp"?: number,"slug"?: string,"status"?: Database["public"]['Enums']["bot_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"bots_legacy_202610": {
                  Row: {
                    "bot_key": string,"fired_count": number,"id": string,"last_action": string | null,"last_action_at": string | null,"mode": string,"pnl_gbp": number,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bot_key": string,"fired_count"?: number,"id"?: string,"last_action"?: string | null,"last_action_at"?: string | null,"mode"?: string,"pnl_gbp"?: number,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "bot_key"?: string,"fired_count"?: number,"id"?: string,"last_action"?: string | null,"last_action_at"?: string | null,"mode"?: string,"pnl_gbp"?: number,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"commonwealth_members": {
                  Row: {
                    "created_at": string,"id": string,"joined_at": string,"role": string,"tribe_name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"joined_at"?: string,"role"?: string,"tribe_name": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"joined_at"?: string,"role"?: string,"tribe_name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"discipline_events": {
                  Row: {
                    "cooldown_until": string | null,"created_at": string,"id": string,"note": string,"score": number,"trigger_type": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cooldown_until"?: string | null,"created_at"?: string,"id"?: string,"note"?: string,"score"?: number,"trigger_type": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "cooldown_until"?: string | null,"created_at"?: string,"id"?: string,"note"?: string,"score"?: number,"trigger_type"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"discipline_events_legacy_202610": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"note": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind": string,"note": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"note"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"discipline_states": {
                  Row: {
                    "lock_kind": string | null,"locked_until": string | null,"score": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "lock_kind"?: string | null,"locked_until"?: string | null,"score"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "lock_kind"?: string | null,"locked_until"?: string | null,"score"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"elite_signals": {
                  Row: {
                    "amount": number | null,"created_at": string,"id": string,"raw": NonNullable<Json>,"side": Database["public"]['Enums']["trade_side"],"signal_at": string,"symbol": string,"tx_hash": string,"updated_at": string,"wallet_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number | null,"created_at"?: string,"id"?: string,"raw"?: NonNullable<Json>,"side": Database["public"]['Enums']["trade_side"],"signal_at"?: string,"symbol": string,"tx_hash": string,"updated_at"?: string,"wallet_id": string
                  }
                  Update: {
                    "amount"?: number | null,"created_at"?: string,"id"?: string,"raw"?: NonNullable<Json>,"side"?: Database["public"]['Enums']["trade_side"],"signal_at"?: string,"symbol"?: string,"tx_hash"?: string,"updated_at"?: string,"wallet_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "elite_signals_wallet_id_fkey"
      columns: ["wallet_id"]
isOneToOne: false
      referencedRelation: "elite_wallets"
      referencedColumns: ["id"]
    }
                  ]
                },"elite_wallets": {
                  Row: {
                    "active": boolean,"chain": string,"created_at": string,"id": string,"last_seen_at": string | null,"pnl_30d": number | null,"score": number,"updated_at": string,"wallet_address": string,"win_rate": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"chain"?: string,"created_at"?: string,"id"?: string,"last_seen_at"?: string | null,"pnl_30d"?: number | null,"score"?: number,"updated_at"?: string,"wallet_address": string,"win_rate"?: number | null
                  }
                  Update: {
                    "active"?: boolean,"chain"?: string,"created_at"?: string,"id"?: string,"last_seen_at"?: string | null,"pnl_30d"?: number | null,"score"?: number,"updated_at"?: string,"wallet_address"?: string,"win_rate"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"elites": {
                  Row: {
                    "created_at": string,"id": string,"label": string,"score": number | null,"user_id": string,"wallet_address": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"label": string,"score"?: number | null,"user_id": string,"wallet_address"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"label"?: string,"score"?: number | null,"user_id"?: string,"wallet_address"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"exchange_connections": {
                  Row: {
                    "key_hint": string | null,"label": string | null,"paper_mode": boolean,"updated_at": string,"user_id": string,"venue": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key_hint"?: string | null,"label"?: string | null,"paper_mode"?: boolean,"updated_at"?: string,"user_id": string,"venue": string
                  }
                  Update: {
                    "key_hint"?: string | null,"label"?: string | null,"paper_mode"?: boolean,"updated_at"?: string,"user_id"?: string,"venue"?: string
                  }
                  Relationships: [
                    
                  ]
                },"execution_orders": {
                  Row: {
                    "amount_gbp": number,"cap_used_gbp": number,"created_at": string,"exchange": string,"external_order_id": string | null,"gate5": NonNullable<Json>,"id": string,"mode": Database["public"]['Enums']["trade_mode"],"price": number | null,"side": Database["public"]['Enums']["trade_side"],"status": string,"symbol": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_gbp": number,"cap_used_gbp"?: number,"created_at"?: string,"exchange": string,"external_order_id"?: string | null,"gate5"?: NonNullable<Json>,"id"?: string,"mode"?: Database["public"]['Enums']["trade_mode"],"price"?: number | null,"side": Database["public"]['Enums']["trade_side"],"status"?: string,"symbol": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount_gbp"?: number,"cap_used_gbp"?: number,"created_at"?: string,"exchange"?: string,"external_order_id"?: string | null,"gate5"?: NonNullable<Json>,"id"?: string,"mode"?: Database["public"]['Enums']["trade_mode"],"price"?: number | null,"side"?: Database["public"]['Enums']["trade_side"],"status"?: string,"symbol"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"finance_dishes": {
                  Row: {
                    "created_at": string,"daily_cap_gbp": number,"id": string,"live_gbp": number,"safety_gbp": number,"simulator_gbp": number,"total_gbp": number,"updated_at": string,"user_id": string,"week_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"daily_cap_gbp"?: number,"id"?: string,"live_gbp"?: number,"safety_gbp"?: number,"simulator_gbp"?: number,"total_gbp"?: number,"updated_at"?: string,"user_id": string,"week_start"?: string
                  }
                  Update: {
                    "created_at"?: string,"daily_cap_gbp"?: number,"id"?: string,"live_gbp"?: number,"safety_gbp"?: number,"simulator_gbp"?: number,"total_gbp"?: number,"updated_at"?: string,"user_id"?: string,"week_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"finance_dishes_legacy_202610": {
                  Row: {
                    "day_cap_gbp": number,"day_spent_gbp": number,"fake_gbp": number,"live_gbp": number,"safety_gbp": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day_cap_gbp"?: number,"day_spent_gbp"?: number,"fake_gbp"?: number,"live_gbp"?: number,"safety_gbp"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "day_cap_gbp"?: number,"day_spent_gbp"?: number,"fake_gbp"?: number,"live_gbp"?: number,"safety_gbp"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"finance_ledger": {
                  Row: {
                    "amount_gbp": number,"balance_after": number,"created_at": string,"dish_id": string | null,"entry_type": string,"id": string,"metadata": NonNullable<Json>,"reference": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_gbp": number,"balance_after": number,"created_at"?: string,"dish_id"?: string | null,"entry_type": string,"id"?: string,"metadata"?: NonNullable<Json>,"reference"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount_gbp"?: number,"balance_after"?: number,"created_at"?: string,"dish_id"?: string | null,"entry_type"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"reference"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_ledger_dish_id_fkey"
      columns: ["dish_id"]
isOneToOne: false
      referencedRelation: "finance_dishes"
      referencedColumns: ["id"]
    }
                  ]
                },"guardian_events": {
                  Row: {
                    "action": string,"created_at": string,"drawdown_pct": number | null,"event_type": string,"id": string,"protected_gbp": number,"threshold_pct": number | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action"?: string,"created_at"?: string,"drawdown_pct"?: number | null,"event_type": string,"id"?: string,"protected_gbp"?: number,"threshold_pct"?: number | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "action"?: string,"created_at"?: string,"drawdown_pct"?: number | null,"event_type"?: string,"id"?: string,"protected_gbp"?: number,"threshold_pct"?: number | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"guardian_settings": {
                  Row: {
                    "armed": boolean,"created_at": string,"id": string,"safety_vault_gbp": number,"threshold_pct": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "armed"?: boolean,"created_at"?: string,"id"?: string,"safety_vault_gbp"?: number,"threshold_pct"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "armed"?: boolean,"created_at"?: string,"id"?: string,"safety_vault_gbp"?: number,"threshold_pct"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"guardian_states": {
                  Row: {
                    "drawdown_pct": number,"equity_gbp": number,"locked_at": string | null,"peak_equity_gbp": number,"risk_pct": number,"status": string,"updated_at": string,"user_id": string,"vault_gbp": number
                  }
                  ComputedFields: never
                  Insert: {
                    "drawdown_pct"?: number,"equity_gbp"?: number,"locked_at"?: string | null,"peak_equity_gbp"?: number,"risk_pct"?: number,"status"?: string,"updated_at"?: string,"user_id": string,"vault_gbp"?: number
                  }
                  Update: {
                    "drawdown_pct"?: number,"equity_gbp"?: number,"locked_at"?: string | null,"peak_equity_gbp"?: number,"risk_pct"?: number,"status"?: string,"updated_at"?: string,"user_id"?: string,"vault_gbp"?: number
                  }
                  Relationships: [
                    
                  ]
                },"journey_days": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"day": Database["public"]['Enums']["journey_day"],"id": string,"journey_week_id": string,"proof": NonNullable<Json>,"status": Database["public"]['Enums']["journey_status"],"task": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"day": Database["public"]['Enums']["journey_day"],"id"?: string,"journey_week_id": string,"proof"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["journey_status"],"task"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"day"?: Database["public"]['Enums']["journey_day"],"id"?: string,"journey_week_id"?: string,"proof"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["journey_status"],"task"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "journey_days_journey_week_id_fkey"
      columns: ["journey_week_id"]
isOneToOne: false
      referencedRelation: "journey_weeks"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journey_days_journey_week_id_fkey"
      columns: ["journey_week_id"]
isOneToOne: false
      referencedRelation: "v_journey_progress"
      referencedColumns: ["journey_week_id"]
    }
                  ]
                },"journey_weeks": {
                  Row: {
                    "budget_gbp": number,"created_at": string,"current_day": Database["public"]['Enums']["journey_day"],"id": string,"status": Database["public"]['Enums']["journey_status"],"target_gbp": number | null,"updated_at": string,"user_id": string,"week_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "budget_gbp"?: number,"created_at"?: string,"current_day"?: Database["public"]['Enums']["journey_day"],"id"?: string,"status"?: Database["public"]['Enums']["journey_status"],"target_gbp"?: number | null,"updated_at"?: string,"user_id": string,"week_start"?: string
                  }
                  Update: {
                    "budget_gbp"?: number,"created_at"?: string,"current_day"?: Database["public"]['Enums']["journey_day"],"id"?: string,"status"?: Database["public"]['Enums']["journey_status"],"target_gbp"?: number | null,"updated_at"?: string,"user_id"?: string,"week_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"journeys": {
                  Row: {
                    "created_at": string,"fri_done": boolean,"go_score": number | null,"id": string,"mon_done": boolean,"thu_done": boolean,"tue_done": boolean,"user_id": string,"wed_done": boolean,"week_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"fri_done"?: boolean,"go_score"?: number | null,"id"?: string,"mon_done"?: boolean,"thu_done"?: boolean,"tue_done"?: boolean,"user_id": string,"wed_done"?: boolean,"week_start": string
                  }
                  Update: {
                    "created_at"?: string,"fri_done"?: boolean,"go_score"?: number | null,"id"?: string,"mon_done"?: boolean,"thu_done"?: boolean,"tue_done"?: boolean,"user_id"?: string,"wed_done"?: boolean,"week_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"legacy_splits": {
                  Row: {
                    "created_at": string,"gross_gbp": number,"hmrc_gbp": number,"id": string,"reinvest_gbp": number,"smile_gbp": number,"split_at": string,"updated_at": string,"user_id": string,"vault_gbp": number,"vault_unlock_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"gross_gbp": number,"hmrc_gbp": number,"id"?: string,"reinvest_gbp": number,"smile_gbp": number,"split_at"?: string,"updated_at"?: string,"user_id": string,"vault_gbp": number,"vault_unlock_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"gross_gbp"?: number,"hmrc_gbp"?: number,"id"?: string,"reinvest_gbp"?: number,"smile_gbp"?: number,"split_at"?: string,"updated_at"?: string,"user_id"?: string,"vault_gbp"?: number,"vault_unlock_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"legacy_vaults": {
                  Row: {
                    "hmrc_gbp": number,"id": string,"reinvest_gbp": number,"smile_gbp": number,"updated_at": string,"user_id": string,"vault_gbp": number,"vault_unlock_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "hmrc_gbp"?: number,"id"?: string,"reinvest_gbp"?: number,"smile_gbp"?: number,"updated_at"?: string,"user_id": string,"vault_gbp"?: number,"vault_unlock_at"?: string | null
                  }
                  Update: {
                    "hmrc_gbp"?: number,"id"?: string,"reinvest_gbp"?: number,"smile_gbp"?: number,"updated_at"?: string,"user_id"?: string,"vault_gbp"?: number,"vault_unlock_at"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"nudges": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"kind": string,"read_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: string,"kind": string,"read_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"read_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"portfolio_holdings": {
                  Row: {
                    "avg_price": number,"created_at": string,"id": string,"quantity": number,"symbol": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avg_price"?: number,"created_at"?: string,"id"?: string,"quantity"?: number,"symbol": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "avg_price"?: number,"created_at"?: string,"id"?: string,"quantity"?: number,"symbol"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "avatar_initials": string,"clear_id": string | null,"created_at": string,"display_name": string | null,"exchange_mode": string | null,"experience_level": string | null,"id": string,"onboarding_complete": boolean,"onboarding_step": number,"risk_pct": number | null,"risk_profile": string | null,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_initials"?: string,"clear_id"?: string | null,"created_at"?: string,"display_name"?: string | null,"exchange_mode"?: string | null,"experience_level"?: string | null,"id": string,"onboarding_complete"?: boolean,"onboarding_step"?: number,"risk_pct"?: number | null,"risk_profile"?: string | null,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "avatar_initials"?: string,"clear_id"?: string | null,"created_at"?: string,"display_name"?: string | null,"exchange_mode"?: string | null,"experience_level"?: string | null,"id"?: string,"onboarding_complete"?: boolean,"onboarding_step"?: number,"risk_pct"?: number | null,"risk_profile"?: string | null,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"recoup_plans": {
                  Row: {
                    "day_index": number,"recovered_gbp": number,"status": string,"target_gbp": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "day_index"?: number,"recovered_gbp"?: number,"status"?: string,"target_gbp"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "day_index"?: number,"recovered_gbp"?: number,"status"?: string,"target_gbp"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"simulations": {
                  Row: {
                    "created_at": string,"discipline_proof": boolean,"id": string,"result_gbp": number | null,"stake_gbp": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"discipline_proof"?: boolean,"id"?: string,"result_gbp"?: number | null,"stake_gbp"?: number,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"discipline_proof"?: boolean,"id"?: string,"result_gbp"?: number | null,"stake_gbp"?: number,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"simulator_trades": {
                  Row: {
                    "amount_gbp": number,"closed_at": string | null,"created_at": string,"discipline_proof": boolean,"id": string,"opened_at": string,"pnl_gbp": number | null,"price": number,"side": Database["public"]['Enums']["trade_side"],"status": string,"symbol": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_gbp": number,"closed_at"?: string | null,"created_at"?: string,"discipline_proof"?: boolean,"id"?: string,"opened_at"?: string,"pnl_gbp"?: number | null,"price": number,"side": Database["public"]['Enums']["trade_side"],"status"?: string,"symbol": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount_gbp"?: number,"closed_at"?: string | null,"created_at"?: string,"discipline_proof"?: boolean,"id"?: string,"opened_at"?: string,"pnl_gbp"?: number | null,"price"?: number,"side"?: Database["public"]['Enums']["trade_side"],"status"?: string,"symbol"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"station_sessions": {
                  Row: {
                    "created_at": string,"ended_at": string | null,"id": string,"kill_reason": string | null,"mode": Database["public"]['Enums']["station_mode"],"started_at": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ended_at"?: string | null,"id"?: string,"kill_reason"?: string | null,"mode"?: Database["public"]['Enums']["station_mode"],"started_at"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"ended_at"?: string | null,"id"?: string,"kill_reason"?: string | null,"mode"?: Database["public"]['Enums']["station_mode"],"started_at"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"station_sessions_legacy_202610": {
                  Row: {
                    "go_live_at": string | null,"kill_switch_at": string | null,"killed": boolean,"live": boolean,"paper_mode": boolean,"safety_vault_gbp": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "go_live_at"?: string | null,"kill_switch_at"?: string | null,"killed"?: boolean,"live"?: boolean,"paper_mode"?: boolean,"safety_vault_gbp"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "go_live_at"?: string | null,"kill_switch_at"?: string | null,"killed"?: boolean,"live"?: boolean,"paper_mode"?: boolean,"safety_vault_gbp"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"subscriptions": {
                  Row: {
                    "created_at": string,"current_period_end": string | null,"hybrid_opt_in": boolean,"id": string,"performance_fee_cap_gbp": number,"plan": Database["public"]['Enums']["subscription_plan"],"status": Database["public"]['Enums']["subscription_status"],"stripe_customer_id": string | null,"stripe_subscription_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"current_period_end"?: string | null,"hybrid_opt_in"?: boolean,"id"?: string,"performance_fee_cap_gbp"?: number,"plan"?: Database["public"]['Enums']["subscription_plan"],"status"?: Database["public"]['Enums']["subscription_status"],"stripe_customer_id"?: string | null,"stripe_subscription_id"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"current_period_end"?: string | null,"hybrid_opt_in"?: boolean,"id"?: string,"performance_fee_cap_gbp"?: number,"plan"?: Database["public"]['Enums']["subscription_plan"],"status"?: Database["public"]['Enums']["subscription_status"],"stripe_customer_id"?: string | null,"stripe_subscription_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"timeline": {
                  Row: {
                    "created_at": string,"event_key": string,"id": string,"payload": NonNullable<Json>,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_key": string,"id"?: string,"payload"?: NonNullable<Json>,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"event_key"?: string,"id"?: string,"payload"?: NonNullable<Json>,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"trades": {
                  Row: {
                    "created_at": string,"id": string,"mode": string,"notional_gbp": number,"pnl_gbp": number | null,"side": string,"symbol": string,"traded_on": string,"user_id": string,"venue": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"mode": string,"notional_gbp": number,"pnl_gbp"?: number | null,"side": string,"symbol": string,"traded_on"?: string,"user_id": string,"venue"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"mode"?: string,"notional_gbp"?: number,"pnl_gbp"?: number | null,"side"?: string,"symbol"?: string,"traded_on"?: string,"user_id"?: string,"venue"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"uprm_nudges": {
                  Row: {
                    "created_at": string,"dismissed_at": string | null,"id": string,"message": string,"nudge_type": string,"scheduled_for": string,"sent_at": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dismissed_at"?: string | null,"id"?: string,"message": string,"nudge_type": string,"scheduled_for"?: string,"sent_at"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"dismissed_at"?: string | null,"id"?: string,"message"?: string,"nudge_type"?: string,"scheduled_for"?: string,"sent_at"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"uprm_timeline": {
                  Row: {
                    "created_at": string,"day": Database["public"]['Enums']["journey_day"] | null,"event_type": string,"id": string,"message": string,"metadata": NonNullable<Json>,"next_day": Database["public"]['Enums']["journey_day"] | null,"next_task": string | null,"task": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day"?: Database["public"]['Enums']["journey_day"] | null,"event_type": string,"id"?: string,"message"?: string,"metadata"?: NonNullable<Json>,"next_day"?: Database["public"]['Enums']["journey_day"] | null,"next_task"?: string | null,"task"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"day"?: Database["public"]['Enums']["journey_day"] | null,"event_type"?: string,"id"?: string,"message"?: string,"metadata"?: NonNullable<Json>,"next_day"?: Database["public"]['Enums']["journey_day"] | null,"next_task"?: string | null,"task"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_elite_watchlist": {
                  Row: {
                    "created_at": string,"id": string,"rank": number,"updated_at": string,"user_id": string,"wallet_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"rank": number,"updated_at"?: string,"user_id": string,"wallet_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"rank"?: number,"updated_at"?: string,"user_id"?: string,"wallet_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_elite_watchlist_wallet_id_fkey"
      columns: ["wallet_id"]
isOneToOne: false
      referencedRelation: "elite_wallets"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_scans": {
                  Row: {
                    "id": string,"label": string,"scanned_at": string,"score": number,"user_id": string,"wallet_hint": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"label": string,"scanned_at"?: string,"score"?: number,"user_id": string,"wallet_hint"?: string | null
                  }
                  Update: {
                    "id"?: string,"label"?: string,"scanned_at"?: string,"score"?: number,"user_id"?: string,"wallet_hint"?: string | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "v_bot_monitor": {
                  Row: {
                    "fired_count": number,"health": number,"last_action": string,"last_fired_at": string | null,"name": string,"next_run_at": string | null,"pnl_gbp": number,"slug": string,"status": Database["public"]['Enums']["bot_status"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                           "fired_count"?: number | null,"health"?: number | null,"last_action"?: string | null,"last_fired_at"?: string | null,"name"?: string | null,"next_run_at"?: string | null,"pnl_gbp"?: number | null,"slug"?: string | null,"status"?: Database["public"]['Enums']["bot_status"] | null,"user_id"?: string | null
                         }
                        Update: {
                           "fired_count"?: number | null,"health"?: number | null,"last_action"?: string | null,"last_fired_at"?: string | null,"name"?: string | null,"next_run_at"?: string | null,"pnl_gbp"?: number | null,"slug"?: string | null,"status"?: Database["public"]['Enums']["bot_status"] | null,"user_id"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"v_daily_cap_usage": {
                  Row: {
                    "cap_used_gbp": number | null,"day": string | null,"orders": number,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_journey_progress": {
                  Row: {
                    "current_day": Database["public"]['Enums']["journey_day"],"days_complete": number,"days_total": number,"journey_week_id": string,"user_id": string,"week_start": string,"week_status": Database["public"]['Enums']["journey_status"]
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_portfolio_summary": {
                  Row: {
                    "cost_basis_gbp": number | null,"positions": number,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_welcome_back": {
                  Row: {
                    "created_at": string,"day": Database["public"]['Enums']["journey_day"] | null,"event_type": string,"message": string,"next_day": Database["public"]['Enums']["journey_day"] | null,"next_task": string | null,"task": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "calculate_legacy_split":
{ Args: { "p_gross": number }; Returns: {
              "hmrc_gbp": number,"reinvest_gbp": number,"smile_gbp": number,"vault_gbp": number,"vault_unlock_at": string
            }[]
                           },
"complete_journey_day":
{ Args: { "p_day": Database["public"]['Enums']["journey_day"],"p_user_id": string,"p_week_id": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"day": Database["public"]['Enums']["journey_day"],
"id": string,
"journey_week_id": string,
"proof": NonNullable<Json>,
"status": Database["public"]['Enums']["journey_status"],
"task": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "journey_days"
        isOneToOne: true
        isSetofReturn: false
      } },
"fire_bot":
{ Args: { "p_slug": string,"p_source"?: string,"p_user_id": string }; Returns: {
              "created_at": string,
"fired_count": number,
"health": number,
"id": string,
"last_action": string,
"last_fired_at": string | null,
"name": string,
"next_run_at": string | null,
"pnl_gbp": number,
"slug": string,
"status": Database["public"]['Enums']["bot_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "bots"
        isOneToOne: true
        isSetofReturn: false
      } },
"go_live":
{ Args: { "p_user_id": string }; Returns: {
              "created_at": string,
"ended_at": string | null,
"id": string,
"kill_reason": string | null,
"mode": Database["public"]['Enums']["station_mode"],
"started_at": string,
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "station_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"kill_switch":
{ Args: { "p_reason"?: string,"p_user_id": string }; Returns: undefined
                           },
"seed_member_bots":
{ Args: { "p_user": string }; Returns: undefined
                           },
"seed_user_bots":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"show_limit":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"show_trgm":
{ Args: { "": string }; Returns: (string)[]
                           }
          }
          Enums: {
            "assessment_decision": "go"|"no_go","bot_status": "live"|"armed"|"ready"|"paused"|"killed","journey_day": "mon"|"tue"|"wed"|"thu"|"fri","journey_status": "locked"|"current"|"complete"|"failed","risk_profile": "conservative"|"balanced"|"aggressive","station_mode": "off_air"|"live"|"killed","subscription_plan": "starter"|"pro"|"whale"|"hybrid","subscription_status": "trialing"|"active"|"past_due"|"canceled","trade_mode": "paper"|"live","trade_side": "buy"|"sell"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "assessment_decision": ["go", "no_go"],"bot_status": ["live", "armed", "ready", "paused", "killed"],"journey_day": ["mon", "tue", "wed", "thu", "fri"],"journey_status": ["locked", "current", "complete", "failed"],"risk_profile": ["conservative", "balanced", "aggressive"],"station_mode": ["off_air", "live", "killed"],"subscription_plan": ["starter", "pro", "whale", "hybrid"],"subscription_status": ["trialing", "active", "past_due", "canceled"],"trade_mode": ["paper", "live"],"trade_side": ["buy", "sell"]
          }
        }
} as const
