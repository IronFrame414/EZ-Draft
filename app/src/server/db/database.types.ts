
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ai_assistant_slot": {
                  Row: {
                    "app_user_id": string,"finished_at": string | null,"id": string,"started_at": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_user_id": string,"finished_at"?: string | null,"id"?: string,"started_at"?: string,"tenant_id": string
                  }
                  Update: {
                    "app_user_id"?: string,"finished_at"?: string | null,"id"?: string,"started_at"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_assistant_slot_app_user_id_fkey"
      columns: ["app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_assistant_slot_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_key_attempt": {
                  Row: {
                    "app_user_id": string,"at": string,"id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_user_id": string,"at"?: string,"id"?: string,"tenant_id": string
                  }
                  Update: {
                    "app_user_id"?: string,"at"?: string,"id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_key_attempt_app_user_id_fkey"
      columns: ["app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_key_attempt_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_usage": {
                  Row: {
                    "app_user_id": string,"cost_usd": number,"created_at": string,"id": string,"model": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_user_id": string,"cost_usd": number,"created_at"?: string,"id"?: string,"model": string,"tenant_id": string
                  }
                  Update: {
                    "app_user_id"?: string,"cost_usd"?: number,"created_at"?: string,"id"?: string,"model"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_app_user_id_fkey"
      columns: ["app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"allowance_budget": {
                  Row: {
                    "allowance_category_id": string,"budget_amount": number,"id": string,"project_id": string,"tenant_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "allowance_category_id": string,"budget_amount": number,"id"?: string,"project_id": string,"tenant_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "allowance_category_id"?: string,"budget_amount"?: number,"id"?: string,"project_id"?: string,"tenant_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "allowance_budget_allowance_category_id_tenant_id_fkey"
      columns: ["allowance_category_id","tenant_id"]
isOneToOne: false
      referencedRelation: "allowance_category"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "allowance_budget_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "allowance_budget_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "allowance_budget_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"allowance_category": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "allowance_category_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"app_user": {
                  Row: {
                    "auth_user_id": string | null,"created_at": string,"email": string,"id": string,"ipad_input_mode": string | null,"language": string,"name": string | null,"rail_order": (string)[],"role_preset": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id"?: string | null,"created_at"?: string,"email": string,"id"?: string,"ipad_input_mode"?: string | null,"language"?: string,"name"?: string | null,"rail_order"?: (string)[],"role_preset"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "auth_user_id"?: string | null,"created_at"?: string,"email"?: string,"id"?: string,"ipad_input_mode"?: string | null,"language"?: string,"name"?: string | null,"rail_order"?: (string)[],"role_preset"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"appliance_rating_default": {
                  Row: {
                    "amps": number,"appliance_type": string,"created_at": string,"id": string,"name": string,"tenant_id": string,"updated_at": string,"volts": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amps": number,"appliance_type": string,"created_at"?: string,"id"?: string,"name": string,"tenant_id": string,"updated_at"?: string,"volts": number
                  }
                  Update: {
                    "amps"?: number,"appliance_type"?: string,"created_at"?: string,"id"?: string,"name"?: string,"tenant_id"?: string,"updated_at"?: string,"volts"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "appliance_rating_default_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"backup_run": {
                  Row: {
                    "bytes_copied": number,"created_at": string,"error": string | null,"files_cursor": string | null,"finished_at": string | null,"id": string,"kind": string,"location": string | null,"objects_copied": number,"objects_hidden": number,"objects_skipped": number,"scope": string,"started_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bytes_copied"?: number,"created_at"?: string,"error"?: string | null,"files_cursor"?: string | null,"finished_at"?: string | null,"id"?: string,"kind": string,"location"?: string | null,"objects_copied"?: number,"objects_hidden"?: number,"objects_skipped"?: number,"scope"?: string,"started_at"?: string,"status"?: string
                  }
                  Update: {
                    "bytes_copied"?: number,"created_at"?: string,"error"?: string | null,"files_cursor"?: string | null,"finished_at"?: string | null,"id"?: string,"kind"?: string,"location"?: string | null,"objects_copied"?: number,"objects_hidden"?: number,"objects_skipped"?: number,"scope"?: string,"started_at"?: string,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"benchmark_run": {
                  Row: {
                    "app_version": string,"created_by": string | null,"device": NonNullable<Json>,"id": string,"results": NonNullable<Json>,"run_at": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_version": string,"created_by"?: string | null,"device": NonNullable<Json>,"id"?: string,"results": NonNullable<Json>,"run_at"?: string,"tenant_id": string
                  }
                  Update: {
                    "app_version"?: string,"created_by"?: string | null,"device"?: NonNullable<Json>,"id"?: string,"results"?: NonNullable<Json>,"run_at"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "benchmark_run_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "benchmark_run_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_account": {
                  Row: {
                    "current_period_end": string | null,"lapsed_at": string | null,"last_event_at": string | null,"office_seats_billed": number,"status": string,"stripe_customer_id": string,"stripe_subscription_id": string | null,"tenant_id": string,"trial_ends_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "current_period_end"?: string | null,"lapsed_at"?: string | null,"last_event_at"?: string | null,"office_seats_billed"?: number,"status": string,"stripe_customer_id": string,"stripe_subscription_id"?: string | null,"tenant_id": string,"trial_ends_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "current_period_end"?: string | null,"lapsed_at"?: string | null,"last_event_at"?: string | null,"office_seats_billed"?: number,"status"?: string,"stripe_customer_id"?: string,"stripe_subscription_id"?: string | null,"tenant_id"?: string,"trial_ends_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_account_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_event": {
                  Row: {
                    "id": string,"received_at": string,"tenant_id": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id": string,"received_at"?: string,"tenant_id": string,"type": string
                  }
                  Update: {
                    "id"?: string,"received_at"?: string,"tenant_id"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_event_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"camera_view": {
                  Row: {
                    "created_at": string,"created_by": string | null,"eye_height": number | null,"fov": number,"half_height": number | null,"id": string,"mode": string,"name": string,"position": (number)[],"project_id": string,"target": (number)[],"tenant_id": string,"thumb_path": string | null,"up": (number)[],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"eye_height"?: number | null,"fov": number,"half_height"?: number | null,"id"?: string,"mode": string,"name": string,"position": (number)[],"project_id": string,"target": (number)[],"tenant_id": string,"thumb_path"?: string | null,"up": (number)[],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"eye_height"?: number | null,"fov"?: number,"half_height"?: number | null,"id"?: string,"mode"?: string,"name"?: string,"position"?: (number)[],"project_id"?: string,"target"?: (number)[],"tenant_id"?: string,"thumb_path"?: string | null,"up"?: (number)[],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "camera_view_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "camera_view_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "camera_view_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"catalog_category": {
                  Row: {
                    "allowance_category_id": string | null,"created_at": string,"id": string,"is_custom": boolean,"key": string,"markup_pct": number | null,"name": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allowance_category_id"?: string | null,"created_at"?: string,"id"?: string,"is_custom"?: boolean,"key": string,"markup_pct"?: number | null,"name"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "allowance_category_id"?: string | null,"created_at"?: string,"id"?: string,"is_custom"?: boolean,"key"?: string,"markup_pct"?: number | null,"name"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "catalog_category_allowance_category_id_tenant_id_fkey"
      columns: ["allowance_category_id","tenant_id"]
isOneToOne: false
      referencedRelation: "allowance_category"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "catalog_category_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"catalog_item": {
                  Row: {
                    "ai_confidence": NonNullable<Json>,"allowance_category": string | null,"brand": string | null,"category": string,"created_at": string,"creates": Json | null,"deleted_at": string | null,"depth": number | null,"discipline": string | null,"discontinued_at": string | null,"electrical": Json | null,"elevation_symbol": string | null,"finish": string | null,"height": number | null,"id": string,"install_specs": NonNullable<Json>,"is_standard_spec": boolean,"layer": string | null,"lead_time_days": number | null,"lead_time_text": string | null,"line": string | null,"markup_pct": number | null,"model": string | null,"mounting_height": number | null,"name": string,"plan_symbols": Json | null,"plumbing": Json | null,"project_id": string | null,"sell_price": number | null,"shape": Json | null,"sku": string | null,"source_url": string | null,"spec_sheet_path": string | null,"subcategory": string | null,"supplier": string | null,"takeoff_items": Json | null,"tenant_id": string,"texture_path": string | null,"thumb_path": string | null,"unit_cost": number | null,"updated_at": string,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_confidence"?: NonNullable<Json>,"allowance_category"?: string | null,"brand"?: string | null,"category": string,"created_at"?: string,"creates"?: Json | null,"deleted_at"?: string | null,"depth"?: number | null,"discipline"?: string | null,"discontinued_at"?: string | null,"electrical"?: Json | null,"elevation_symbol"?: string | null,"finish"?: string | null,"height"?: number | null,"id"?: string,"install_specs"?: NonNullable<Json>,"is_standard_spec"?: boolean,"layer"?: string | null,"lead_time_days"?: number | null,"lead_time_text"?: string | null,"line"?: string | null,"markup_pct"?: number | null,"model"?: string | null,"mounting_height"?: number | null,"name": string,"plan_symbols"?: Json | null,"plumbing"?: Json | null,"project_id"?: string | null,"sell_price"?: number | null,"shape"?: Json | null,"sku"?: string | null,"source_url"?: string | null,"spec_sheet_path"?: string | null,"subcategory"?: string | null,"supplier"?: string | null,"takeoff_items"?: Json | null,"tenant_id": string,"texture_path"?: string | null,"thumb_path"?: string | null,"unit_cost"?: number | null,"updated_at"?: string,"width"?: number | null
                  }
                  Update: {
                    "ai_confidence"?: NonNullable<Json>,"allowance_category"?: string | null,"brand"?: string | null,"category"?: string,"created_at"?: string,"creates"?: Json | null,"deleted_at"?: string | null,"depth"?: number | null,"discipline"?: string | null,"discontinued_at"?: string | null,"electrical"?: Json | null,"elevation_symbol"?: string | null,"finish"?: string | null,"height"?: number | null,"id"?: string,"install_specs"?: NonNullable<Json>,"is_standard_spec"?: boolean,"layer"?: string | null,"lead_time_days"?: number | null,"lead_time_text"?: string | null,"line"?: string | null,"markup_pct"?: number | null,"model"?: string | null,"mounting_height"?: number | null,"name"?: string,"plan_symbols"?: Json | null,"plumbing"?: Json | null,"project_id"?: string | null,"sell_price"?: number | null,"shape"?: Json | null,"sku"?: string | null,"source_url"?: string | null,"spec_sheet_path"?: string | null,"subcategory"?: string | null,"supplier"?: string | null,"takeoff_items"?: Json | null,"tenant_id"?: string,"texture_path"?: string | null,"thumb_path"?: string | null,"unit_cost"?: number | null,"updated_at"?: string,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "catalog_item_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "catalog_item_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"catalog_price_check": {
                  Row: {
                    "catalog_item_id": string,"created_at": string,"decided_at": string | null,"discontinued": boolean,"id": string,"job_id": string,"project_id": string,"read_unit_cost": number | null,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "catalog_item_id": string,"created_at"?: string,"decided_at"?: string | null,"discontinued"?: boolean,"id"?: string,"job_id": string,"project_id": string,"read_unit_cost"?: number | null,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "catalog_item_id"?: string,"created_at"?: string,"decided_at"?: string | null,"discontinued"?: boolean,"id"?: string,"job_id"?: string,"project_id"?: string,"read_unit_cost"?: number | null,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "catalog_price_check_catalog_item_id_fkey"
      columns: ["catalog_item_id"]
isOneToOne: false
      referencedRelation: "catalog_item"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "catalog_price_check_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "catalog_price_check_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "catalog_price_check_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"catalog_read": {
                  Row: {
                    "confidence": NonNullable<Json>,"created_at": string,"created_by": string,"fields": NonNullable<Json>,"id": string,"job_id": string,"mode": string,"page_cost": number | null,"project_id": string,"source_url": string | null,"tenant_id": string,"texture_path": string | null,"thumb_path": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "confidence"?: NonNullable<Json>,"created_at"?: string,"created_by": string,"fields"?: NonNullable<Json>,"id"?: string,"job_id": string,"mode": string,"page_cost"?: number | null,"project_id": string,"source_url"?: string | null,"tenant_id": string,"texture_path"?: string | null,"thumb_path"?: string | null
                  }
                  Update: {
                    "confidence"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string,"fields"?: NonNullable<Json>,"id"?: string,"job_id"?: string,"mode"?: string,"page_cost"?: number | null,"project_id"?: string,"source_url"?: string | null,"tenant_id"?: string,"texture_path"?: string | null,"thumb_path"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "catalog_read_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "catalog_read_job_id_fkey"
      columns: ["job_id"]
isOneToOne: true
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "catalog_read_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "catalog_read_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"client_link_attempt": {
                  Row: {
                    "action": string,"at": string,"id": string,"ip_key": string | null,"project_id": string,"sent_package_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action"?: string,"at"?: string,"id"?: string,"ip_key"?: string | null,"project_id": string,"sent_package_id": string,"tenant_id": string
                  }
                  Update: {
                    "action"?: string,"at"?: string,"id"?: string,"ip_key"?: string | null,"project_id"?: string,"sent_package_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_link_attempt_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "client_link_attempt_sent_package_id_fkey"
      columns: ["sent_package_id"]
isOneToOne: false
      referencedRelation: "sent_package"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_link_attempt_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"code_check_run": {
                  Row: {
                    "accepted_notes": NonNullable<Json>,"created_at": string,"created_by": string | null,"edition": string,"id": string,"model_version_id": string | null,"project_id": string,"tenant_id": string,"warnings": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_notes"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"edition": string,"id"?: string,"model_version_id"?: string | null,"project_id": string,"tenant_id": string,"warnings"?: NonNullable<Json>
                  }
                  Update: {
                    "accepted_notes"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"edition"?: string,"id"?: string,"model_version_id"?: string | null,"project_id"?: string,"tenant_id"?: string,"warnings"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "code_check_run_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "code_check_run_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "code_check_run_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "code_check_run_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"code_rule": {
                  Row: {
                    "applies_to": string,"check_text": string,"code": string,"created_at": string,"edition_difference": string | null,"id": string,"needs": string | null,"note": string | null,"rule_group": string,"rule_id": string,"rule_trigger": string,"rule_type": string,"section_fbc8_nec2020": string | null,"section_fbc9_nec2023": string | null,"severity": string,"source": string,"tenant_id": string | null,"title": string,"updated_at": string,"url": string | null,"verified_at": string | null,"verified_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "applies_to": string,"check_text": string,"code": string,"created_at"?: string,"edition_difference"?: string | null,"id"?: string,"needs"?: string | null,"note"?: string | null,"rule_group": string,"rule_id": string,"rule_trigger": string,"rule_type": string,"section_fbc8_nec2020"?: string | null,"section_fbc9_nec2023"?: string | null,"severity"?: string,"source": string,"tenant_id"?: string | null,"title": string,"updated_at"?: string,"url"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null
                  }
                  Update: {
                    "applies_to"?: string,"check_text"?: string,"code"?: string,"created_at"?: string,"edition_difference"?: string | null,"id"?: string,"needs"?: string | null,"note"?: string | null,"rule_group"?: string,"rule_id"?: string,"rule_trigger"?: string,"rule_type"?: string,"section_fbc8_nec2020"?: string | null,"section_fbc9_nec2023"?: string | null,"severity"?: string,"source"?: string,"tenant_id"?: string | null,"title"?: string,"updated_at"?: string,"url"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "code_rule_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "code_rule_verified_by_fkey"
      columns: ["verified_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"code_rule_review": {
                  Row: {
                    "created_at": string,"id": string,"note": string | null,"rule_id": string,"section_next_override": string | null,"tenant_id": string,"updated_at": string,"verified_at": string | null,"verified_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"note"?: string | null,"rule_id": string,"section_next_override"?: string | null,"tenant_id": string,"updated_at"?: string,"verified_at"?: string | null,"verified_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"note"?: string | null,"rule_id"?: string,"section_next_override"?: string | null,"tenant_id"?: string,"updated_at"?: string,"verified_at"?: string | null,"verified_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "code_rule_review_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "code_rule_review_verified_by_fkey"
      columns: ["verified_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"company_signup": {
                  Row: {
                    "company_name": string,"consumed_at": string | null,"created_at": string,"dropped_at": string | null,"email": string,"expires_at": string,"id": string,"ip_key_hash": string | null,"person_name": string,"tenant_id": string | null,"terms_accepted_at": string,"token_sha256": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_name": string,"consumed_at"?: string | null,"created_at"?: string,"dropped_at"?: string | null,"email": string,"expires_at"?: string,"id"?: string,"ip_key_hash"?: string | null,"person_name": string,"tenant_id"?: string | null,"terms_accepted_at"?: string,"token_sha256": string
                  }
                  Update: {
                    "company_name"?: string,"consumed_at"?: string | null,"created_at"?: string,"dropped_at"?: string | null,"email"?: string,"expires_at"?: string,"id"?: string,"ip_key_hash"?: string | null,"person_name"?: string,"tenant_id"?: string | null,"terms_accepted_at"?: string,"token_sha256"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_signup_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"customer": {
                  Row: {
                    "address": string | null,"archived_at": string | null,"created_at": string,"email": string,"id": string,"name": string,"phone": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"archived_at"?: string | null,"created_at"?: string,"email": string,"id"?: string,"name": string,"phone"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"archived_at"?: string | null,"created_at"?: string,"email"?: string,"id"?: string,"name"?: string,"phone"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"design_option_cost_line": {
                  Row: {
                    "created_at": string,"id": string,"item": string,"option_id": string,"project_id": string,"qty": number,"sort": number,"tenant_id": string,"unit_cost": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"item": string,"option_id": string,"project_id": string,"qty": number,"sort"?: number,"tenant_id": string,"unit_cost": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"item"?: string,"option_id"?: string,"project_id"?: string,"qty"?: number,"sort"?: number,"tenant_id"?: string,"unit_cost"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "design_option_cost_line_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "design_option_cost_line_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"detail": {
                  Row: {
                    "created_at": string,"created_by": string | null,"data": NonNullable<Json>,"id": string,"scale": string,"tenant_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"data": NonNullable<Json>,"id"?: string,"scale": string,"tenant_id": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"data"?: NonNullable<Json>,"id"?: string,"scale"?: string,"tenant_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "detail_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "detail_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"edge_profile": {
                  Row: {
                    "created_at": string,"id": string,"key": string,"name": string,"position": number,"radius": number | null,"section_svg": string,"tenant_id": string,"thickness": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"key": string,"name": string,"position": number,"radius"?: number | null,"section_svg": string,"tenant_id": string,"thickness"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"key"?: string,"name"?: string,"position"?: number,"radius"?: number | null,"section_svg"?: string,"tenant_id"?: string,"thickness"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "edge_profile_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"edit_lock": {
                  Row: {
                    "device_id": string | null,"holder_app_user_id": string | null,"lock_epoch": number,"offline": boolean,"project_id": string,"since": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "device_id"?: string | null,"holder_app_user_id"?: string | null,"lock_epoch"?: number,"offline"?: boolean,"project_id": string,"since"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "device_id"?: string | null,"holder_app_user_id"?: string | null,"lock_epoch"?: number,"offline"?: boolean,"project_id"?: string,"since"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "edit_lock_holder_app_user_id_fkey"
      columns: ["holder_app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "edit_lock_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "edit_lock_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"edit_request": {
                  Row: {
                    "deadline_at": string,"id": string,"project_id": string,"requested_at": string,"requester_app_user_id": string,"responded_at": string | null,"response": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deadline_at": string,"id"?: string,"project_id": string,"requested_at"?: string,"requester_app_user_id": string,"responded_at"?: string | null,"response"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "deadline_at"?: string,"id"?: string,"project_id"?: string,"requested_at"?: string,"requester_app_user_id"?: string,"responded_at"?: string | null,"response"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "edit_request_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "edit_request_requester_app_user_id_fkey"
      columns: ["requester_app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "edit_request_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"electrical_calc": {
                  Row: {
                    "case": string,"created_at": string,"id": string,"inputs": NonNullable<Json>,"method": string,"model_version_id": string,"project_id": string,"results": NonNullable<Json>,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "case": string,"created_at"?: string,"id"?: string,"inputs"?: NonNullable<Json>,"method": string,"model_version_id": string,"project_id": string,"results"?: NonNullable<Json>,"tenant_id": string
                  }
                  Update: {
                    "case"?: string,"created_at"?: string,"id"?: string,"inputs"?: NonNullable<Json>,"method"?: string,"model_version_id"?: string,"project_id"?: string,"results"?: NonNullable<Json>,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "electrical_calc_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "electrical_calc_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "electrical_calc_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"error_alert": {
                  Row: {
                    "email_claim": string | null,"emailed_at": string | null,"fingerprint": string,"first_seen_at": string,"id": string,"kind": string,"last_seen_at": string,"occurrences": number,"project_id": string | null,"ref": string | null,"source": string,"tenant_id": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "email_claim"?: string | null,"emailed_at"?: string | null,"fingerprint": string,"first_seen_at"?: string,"id"?: string,"kind": string,"last_seen_at"?: string,"occurrences"?: number,"project_id"?: string | null,"ref"?: string | null,"source": string,"tenant_id"?: string | null,"title": string
                  }
                  Update: {
                    "email_claim"?: string | null,"emailed_at"?: string | null,"fingerprint"?: string,"first_seen_at"?: string,"id"?: string,"kind"?: string,"last_seen_at"?: string,"occurrences"?: number,"project_id"?: string | null,"ref"?: string | null,"source"?: string,"tenant_id"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "error_alert_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "error_alert_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"error_tunnel_throttle": {
                  Row: {
                    "at": string,"id": string,"key_hash": string,"scope": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"id"?: string,"key_hash": string,"scope"?: string
                  }
                  Update: {
                    "at"?: string,"id"?: string,"key_hash"?: string,"scope"?: string
                  }
                  Relationships: [
                    
                  ]
                },"event_log": {
                  Row: {
                    "action": string,"actor_app_user_id": string | null,"actor_name": string | null,"at": string,"details": NonNullable<Json>,"id": string,"ip": unknown,"object_id": string,"object_type": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_app_user_id"?: string | null,"actor_name"?: string | null,"at"?: string,"details"?: NonNullable<Json>,"id"?: string,"ip"?: unknown,"object_id": string,"object_type": string,"tenant_id": string
                  }
                  Update: {
                    "action"?: string,"actor_app_user_id"?: string | null,"actor_name"?: string | null,"at"?: string,"details"?: NonNullable<Json>,"id"?: string,"ip"?: unknown,"object_id"?: string,"object_type"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_log_actor_app_user_id_fkey"
      columns: ["actor_app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_log_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"field_measure_request": {
                  Row: {
                    "cancelled_at": string | null,"cancelled_by": string | null,"created_at": string,"id": string,"last_sent_at": string,"membership_id": string | null,"project_id": string,"requested_by": string | null,"sent_count": number,"sent_to_name": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"id"?: string,"last_sent_at"?: string,"membership_id"?: string | null,"project_id": string,"requested_by"?: string | null,"sent_count"?: number,"sent_to_name": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "cancelled_at"?: string | null,"cancelled_by"?: string | null,"created_at"?: string,"id"?: string,"last_sent_at"?: string,"membership_id"?: string | null,"project_id"?: string,"requested_by"?: string | null,"sent_count"?: number,"sent_to_name"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_measure_request_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measure_request_membership_id_fkey"
      columns: ["membership_id"]
isOneToOne: false
      referencedRelation: "membership"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measure_request_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "field_measure_request_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measure_request_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"field_measure_session": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"project_id": string,"rooms": NonNullable<Json>,"sent_at": string | null,"sent_by": string | null,"sent_change_id": string | null,"tenant_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"project_id": string,"rooms"?: NonNullable<Json>,"sent_at"?: string | null,"sent_by"?: string | null,"sent_change_id"?: string | null,"tenant_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"project_id"?: string,"rooms"?: NonNullable<Json>,"sent_at"?: string | null,"sent_by"?: string | null,"sent_change_id"?: string | null,"tenant_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_measure_session_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measure_session_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "field_measure_session_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measure_session_sent_change_id_fkey"
      columns: ["sent_change_id"]
isOneToOne: false
      referencedRelation: "offline_change"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measure_session_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measure_session_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"field_measurement": {
                  Row: {
                    "base_version_id": string | null,"change_id": string | null,"created_at": string,"drawing_value": number,"field_pack_issue_id": string | null,"id": string,"measured_value": number,"note": string | null,"object_id": string | null,"photo_path": string | null,"point_a": NonNullable<Json>,"point_b": NonNullable<Json>,"project_id": string,"room_id": string | null,"status": string,"submitted_at": string,"submitted_by": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base_version_id"?: string | null,"change_id"?: string | null,"created_at"?: string,"drawing_value": number,"field_pack_issue_id"?: string | null,"id"?: string,"measured_value": number,"note"?: string | null,"object_id"?: string | null,"photo_path"?: string | null,"point_a": NonNullable<Json>,"point_b": NonNullable<Json>,"project_id": string,"room_id"?: string | null,"status"?: string,"submitted_at": string,"submitted_by"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "base_version_id"?: string | null,"change_id"?: string | null,"created_at"?: string,"drawing_value"?: number,"field_pack_issue_id"?: string | null,"id"?: string,"measured_value"?: number,"note"?: string | null,"object_id"?: string | null,"photo_path"?: string | null,"point_a"?: NonNullable<Json>,"point_b"?: NonNullable<Json>,"project_id"?: string,"room_id"?: string | null,"status"?: string,"submitted_at"?: string,"submitted_by"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_measurement_base_version_id_fkey"
      columns: ["base_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measurement_change_id_fkey"
      columns: ["change_id"]
isOneToOne: true
      referencedRelation: "offline_change"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measurement_field_pack_issue_id_fkey"
      columns: ["field_pack_issue_id"]
isOneToOne: false
      referencedRelation: "field_pack_issue"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measurement_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "field_measurement_submitted_by_fkey"
      columns: ["submitted_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measurement_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"field_measurement_review": {
                  Row: {
                    "decided_at": string,"decision": string,"id": string,"measurement_id": string,"note": string | null,"project_id": string,"reviewer": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "decided_at"?: string,"decision": string,"id"?: string,"measurement_id": string,"note"?: string | null,"project_id": string,"reviewer"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "decided_at"?: string,"decision"?: string,"id"?: string,"measurement_id"?: string,"note"?: string | null,"project_id"?: string,"reviewer"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_measurement_review_measurement_id_fkey"
      columns: ["measurement_id"]
isOneToOne: true
      referencedRelation: "field_measurement"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measurement_review_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "field_measurement_review_reviewer_fkey"
      columns: ["reviewer"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_measurement_review_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"field_pack_issue": {
                  Row: {
                    "id": string,"issued_at": string,"issued_by": string | null,"model_version_id": string,"note": string | null,"pdf_job_id": string | null,"project_id": string,"task_ids": (string)[],"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"issued_at"?: string,"issued_by"?: string | null,"model_version_id": string,"note"?: string | null,"pdf_job_id"?: string | null,"project_id": string,"task_ids"?: (string)[],"tenant_id": string
                  }
                  Update: {
                    "id"?: string,"issued_at"?: string,"issued_by"?: string | null,"model_version_id"?: string,"note"?: string | null,"pdf_job_id"?: string | null,"project_id"?: string,"task_ids"?: (string)[],"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_pack_issue_issued_by_fkey"
      columns: ["issued_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_pack_issue_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_pack_issue_pdf_job_id_fkey"
      columns: ["pdf_job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_pack_issue_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "field_pack_issue_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"field_pin": {
                  Row: {
                    "base_version_id": string | null,"change_id": string | null,"created_at": string,"created_by": string | null,"delta": number | null,"drawing": number | null,"field_pack_issue_id": string | null,"id": string,"kind": string,"measured": number | null,"note": string | null,"object_id": string | null,"photo_path": string | null,"project_id": string,"room_id": string | null,"status": string,"tenant_id": string,"xy": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "base_version_id"?: string | null,"change_id"?: string | null,"created_at": string,"created_by"?: string | null,"delta"?: number | null,"drawing"?: number | null,"field_pack_issue_id"?: string | null,"id"?: string,"kind": string,"measured"?: number | null,"note"?: string | null,"object_id"?: string | null,"photo_path"?: string | null,"project_id": string,"room_id"?: string | null,"status"?: string,"tenant_id": string,"xy": NonNullable<Json>
                  }
                  Update: {
                    "base_version_id"?: string | null,"change_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"delta"?: number | null,"drawing"?: number | null,"field_pack_issue_id"?: string | null,"id"?: string,"kind"?: string,"measured"?: number | null,"note"?: string | null,"object_id"?: string | null,"photo_path"?: string | null,"project_id"?: string,"room_id"?: string | null,"status"?: string,"tenant_id"?: string,"xy"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_pin_base_version_id_fkey"
      columns: ["base_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_pin_change_id_fkey"
      columns: ["change_id"]
isOneToOne: true
      referencedRelation: "offline_change"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_pin_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_pin_field_pack_issue_id_fkey"
      columns: ["field_pack_issue_id"]
isOneToOne: false
      referencedRelation: "field_pack_issue"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_pin_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "field_pin_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"field_task": {
                  Row: {
                    "created_at": string,"done_at": string | null,"done_by": string | null,"done_change_id": string | null,"edited_on_phone_at": string | null,"id": string,"job_id": string | null,"linked_objects": NonNullable<Json>,"phase": string,"phase_position": number,"photos": NonNullable<Json>,"position": number,"project_id": string,"room": string,"room_id": string | null,"status": string,"tenant_id": string,"text_en": string,"text_es": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"done_at"?: string | null,"done_by"?: string | null,"done_change_id"?: string | null,"edited_on_phone_at"?: string | null,"id"?: string,"job_id"?: string | null,"linked_objects"?: NonNullable<Json>,"phase": string,"phase_position": number,"photos"?: NonNullable<Json>,"position": number,"project_id": string,"room"?: string,"room_id"?: string | null,"status"?: string,"tenant_id": string,"text_en": string,"text_es"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"done_at"?: string | null,"done_by"?: string | null,"done_change_id"?: string | null,"edited_on_phone_at"?: string | null,"id"?: string,"job_id"?: string | null,"linked_objects"?: NonNullable<Json>,"phase"?: string,"phase_position"?: number,"photos"?: NonNullable<Json>,"position"?: number,"project_id"?: string,"room"?: string,"room_id"?: string | null,"status"?: string,"tenant_id"?: string,"text_en"?: string,"text_es"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "field_task_done_by_fkey"
      columns: ["done_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_task_done_change_id_fkey"
      columns: ["done_change_id"]
isOneToOne: false
      referencedRelation: "offline_change"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_task_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "field_task_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "field_task_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"import_review_item": {
                  Row: {
                    "created_at": string,"decision": string | null,"fix": Json | null,"id": string,"item_id": string,"job_id": string,"project_id": string,"tenant_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"decision"?: string | null,"fix"?: Json | null,"id"?: string,"item_id": string,"job_id": string,"project_id": string,"tenant_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"decision"?: string | null,"fix"?: Json | null,"id"?: string,"item_id"?: string,"job_id"?: string,"project_id"?: string,"tenant_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_review_item_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_review_item_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "import_review_item_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_review_item_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"import_session": {
                  Row: {
                    "created_at": string,"error": string | null,"id": string,"items": NonNullable<Json>,"job_id": string | null,"mode": string,"project_id": string,"source_file_id": string | null,"source_kind": string,"status": string,"summary": NonNullable<Json>,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error"?: string | null,"id"?: string,"items"?: NonNullable<Json>,"job_id"?: string | null,"mode"?: string,"project_id": string,"source_file_id"?: string | null,"source_kind": string,"status"?: string,"summary"?: NonNullable<Json>,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"error"?: string | null,"id"?: string,"items"?: NonNullable<Json>,"job_id"?: string | null,"mode"?: string,"project_id"?: string,"source_file_id"?: string | null,"source_kind"?: string,"status"?: string,"summary"?: NonNullable<Json>,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_session_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_session_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "import_session_source_file_id_fkey"
      columns: ["source_file_id"]
isOneToOne: false
      referencedRelation: "source_file"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_session_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"invite": {
                  Row: {
                    "accepted_at": string | null,"cancelled_at": string | null,"code_tries": number,"created_at": string,"created_by": string | null,"expires_at": string,"id": string,"membership_id": string,"secret": string,"sent_by": string | null,"tenant_id": string,"token_sha256": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"cancelled_at"?: string | null,"code_tries"?: number,"created_at"?: string,"created_by"?: string | null,"expires_at": string,"id"?: string,"membership_id": string,"secret": string,"sent_by"?: string | null,"tenant_id": string,"token_sha256": string,"updated_at"?: string
                  }
                  Update: {
                    "accepted_at"?: string | null,"cancelled_at"?: string | null,"code_tries"?: number,"created_at"?: string,"created_by"?: string | null,"expires_at"?: string,"id"?: string,"membership_id"?: string,"secret"?: string,"sent_by"?: string | null,"tenant_id"?: string,"token_sha256"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invite_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invite_membership_id_tenant_id_fkey"
      columns: ["membership_id","tenant_id"]
isOneToOne: false
      referencedRelation: "membership"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "invite_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invite_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"job": {
                  Row: {
                    "attempts": number,"created_at": string,"created_by": string | null,"error": string | null,"finished_at": string | null,"id": string,"kind": string,"lease_expires_at": string | null,"max_attempts": number,"payload": NonNullable<Json>,"progress": number,"project_id": string | null,"result": Json | null,"run_after": string,"run_id": string | null,"started_at": string | null,"state": Json | null,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind": string,"lease_expires_at"?: string | null,"max_attempts": number,"payload"?: NonNullable<Json>,"progress"?: number,"project_id"?: string | null,"result"?: Json | null,"run_after"?: string,"run_id"?: string | null,"started_at"?: string | null,"state"?: Json | null,"status"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"kind"?: string,"lease_expires_at"?: string | null,"max_attempts"?: number,"payload"?: NonNullable<Json>,"progress"?: number,"project_id"?: string | null,"result"?: Json | null,"run_after"?: string,"run_id"?: string | null,"started_at"?: string | null,"state"?: Json | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "job_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "job_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "job_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"library_item": {
                  Row: {
                    "created_at": string,"data": NonNullable<Json>,"id": string,"kind": string,"name": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"data"?: NonNullable<Json>,"id"?: string,"kind": string,"name": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"data"?: NonNullable<Json>,"id"?: string,"kind"?: string,"name"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "library_item_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"markup": {
                  Row: {
                    "author_app_user_id": string | null,"code": string | null,"created_at": string,"file_view": number | null,"geometry": NonNullable<Json>,"id": string,"kind": string,"linked_object_id": string | null,"number": number | null,"order_line_id": string | null,"project_id": string,"source_file_id": string | null,"tag_status": string | null,"target": string,"target_id": string,"tenant_id": string,"text": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "author_app_user_id"?: string | null,"code"?: string | null,"created_at"?: string,"file_view"?: number | null,"geometry": NonNullable<Json>,"id"?: string,"kind": string,"linked_object_id"?: string | null,"number"?: number | null,"order_line_id"?: string | null,"project_id": string,"source_file_id"?: string | null,"tag_status"?: string | null,"target": string,"target_id": string,"tenant_id": string,"text"?: string | null
                  }
                  Update: {
                    "author_app_user_id"?: string | null,"code"?: string | null,"created_at"?: string,"file_view"?: number | null,"geometry"?: NonNullable<Json>,"id"?: string,"kind"?: string,"linked_object_id"?: string | null,"number"?: number | null,"order_line_id"?: string | null,"project_id"?: string,"source_file_id"?: string | null,"tag_status"?: string | null,"target"?: string,"target_id"?: string,"tenant_id"?: string,"text"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "markup_author_app_user_id_fkey"
      columns: ["author_app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "markup_order_line_id_fkey"
      columns: ["order_line_id"]
isOneToOne: false
      referencedRelation: "order_line"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "markup_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "markup_source_file_id_fkey"
      columns: ["source_file_id"]
isOneToOne: false
      referencedRelation: "source_file"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "markup_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"material_selection": {
                  Row: {
                    "created_at": string,"data": NonNullable<Json>,"id": string,"kind": string,"name": string,"project_id": string | null,"source_selection_id": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"data": NonNullable<Json>,"id"?: string,"kind": string,"name": string,"project_id"?: string | null,"source_selection_id"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"data"?: NonNullable<Json>,"id"?: string,"kind"?: string,"name"?: string,"project_id"?: string | null,"source_selection_id"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "material_selection_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "material_selection_source_fkey"
      columns: ["source_selection_id","tenant_id"]
isOneToOne: false
      referencedRelation: "material_selection"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "material_selection_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"membership": {
                  Row: {
                    "created_at": string,"id": string,"invited_at": string | null,"last_active_at": string | null,"role_id": string | null,"scope": string,"status": string,"tenant_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"invited_at"?: string | null,"last_active_at"?: string | null,"role_id"?: string | null,"scope": string,"status": string,"tenant_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"invited_at"?: string | null,"last_active_at"?: string | null,"role_id"?: string | null,"scope"?: string,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membership_role_id_fkey"
      columns: ["role_id","tenant_id"]
isOneToOne: false
      referencedRelation: "role"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "membership_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "membership_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"membership_project": {
                  Row: {
                    "created_at": string,"membership_id": string,"project_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"membership_id": string,"project_id": string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"membership_id"?: string,"project_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membership_project_membership_id_tenant_id_fkey"
      columns: ["membership_id","tenant_id"]
isOneToOne: false
      referencedRelation: "membership"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "membership_project_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "membership_project_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"model_object": {
                  Row: {
                    "created_at": string,"data": NonNullable<Json>,"deleted": boolean,"object_id": string,"project_id": string,"schema_version": number,"tenant_id": string,"type": string,"updated_at": string,"updated_by": string | null,"updated_seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"data": NonNullable<Json>,"deleted"?: boolean,"object_id": string,"project_id": string,"schema_version": number,"tenant_id": string,"type": string,"updated_at"?: string,"updated_by"?: string | null,"updated_seq": number
                  }
                  Update: {
                    "created_at"?: string,"data"?: NonNullable<Json>,"deleted"?: boolean,"object_id"?: string,"project_id"?: string,"schema_version"?: number,"tenant_id"?: string,"type"?: string,"updated_at"?: string,"updated_by"?: string | null,"updated_seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "model_object_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "model_object_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "model_object_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"model_version": {
                  Row: {
                    "cause": string | null,"cleanup_shown_at": string | null,"created_at": string,"created_by": string | null,"id": string,"is_sent": boolean,"is_snapshot": boolean,"keep": boolean,"label": string | null,"model_json": NonNullable<Json>,"parent_version_id": string | null,"preview_path": string | null,"project_id": string,"schema_version": number,"sent_at": string | null,"sent_to": string | null,"tenant_id": string,"version_no": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cause"?: string | null,"cleanup_shown_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_sent"?: boolean,"is_snapshot"?: boolean,"keep"?: boolean,"label"?: string | null,"model_json": NonNullable<Json>,"parent_version_id"?: string | null,"preview_path"?: string | null,"project_id": string,"schema_version": number,"sent_at"?: string | null,"sent_to"?: string | null,"tenant_id": string,"version_no"?: number | null
                  }
                  Update: {
                    "cause"?: string | null,"cleanup_shown_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_sent"?: boolean,"is_snapshot"?: boolean,"keep"?: boolean,"label"?: string | null,"model_json"?: NonNullable<Json>,"parent_version_id"?: string | null,"preview_path"?: string | null,"project_id"?: string,"schema_version"?: number,"sent_at"?: string | null,"sent_to"?: string | null,"tenant_id"?: string,"version_no"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "model_version_parent_version_id_fkey"
      columns: ["parent_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "model_version_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "model_version_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"notification": {
                  Row: {
                    "created_at": string,"emailed_at": string | null,"id": string,"in_app": boolean,"kind": string,"link": string,"payload": NonNullable<Json>,"project_id": string | null,"read_at": string | null,"tenant_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"emailed_at"?: string | null,"id"?: string,"in_app"?: boolean,"kind": string,"link": string,"payload"?: NonNullable<Json>,"project_id"?: string | null,"read_at"?: string | null,"tenant_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"emailed_at"?: string | null,"id"?: string,"in_app"?: boolean,"kind"?: string,"link"?: string,"payload"?: NonNullable<Json>,"project_id"?: string | null,"read_at"?: string | null,"tenant_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_setting": {
                  Row: {
                    "email": boolean,"in_app": boolean,"kind": string,"tenant_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "email"?: boolean,"in_app"?: boolean,"kind": string,"tenant_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "email"?: boolean,"in_app"?: boolean,"kind"?: string,"tenant_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_setting_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_setting_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"offline_change": {
                  Row: {
                    "app_user_id": string,"base_version_id": string | null,"current_version_id": string | null,"device_id": string,"id": string,"kind": string,"ops": NonNullable<Json>,"photo_path": string | null,"project_id": string,"queued_at": string,"status": string,"synced_at": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_user_id": string,"base_version_id"?: string | null,"current_version_id"?: string | null,"device_id": string,"id": string,"kind": string,"ops": NonNullable<Json>,"photo_path"?: string | null,"project_id": string,"queued_at": string,"status"?: string,"synced_at"?: string,"tenant_id": string
                  }
                  Update: {
                    "app_user_id"?: string,"base_version_id"?: string | null,"current_version_id"?: string | null,"device_id"?: string,"id"?: string,"kind"?: string,"ops"?: NonNullable<Json>,"photo_path"?: string | null,"project_id"?: string,"queued_at"?: string,"status"?: string,"synced_at"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "offline_change_app_user_id_fkey"
      columns: ["app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offline_change_base_version_id_fkey"
      columns: ["base_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offline_change_current_version_id_fkey"
      columns: ["current_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offline_change_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "offline_change_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"order_line": {
                  Row: {
                    "code": string,"created_at": string,"face": string | null,"finish": string | null,"id": string,"line_no": number,"project_id": string,"source_file_id": string,"tenant_id": string,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"face"?: string | null,"finish"?: string | null,"id"?: string,"line_no": number,"project_id": string,"source_file_id": string,"tenant_id": string,"width"?: number | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"face"?: string | null,"finish"?: string | null,"id"?: string,"line_no"?: number,"project_id"?: string,"source_file_id"?: string,"tenant_id"?: string,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_line_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "order_line_source_file_id_fkey"
      columns: ["source_file_id"]
isOneToOne: false
      referencedRelation: "source_file"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_line_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"permit_revision": {
                  Row: {
                    "acknowledged_at": string | null,"acknowledged_by": string | null,"acknowledged_name": string | null,"delta_object_ids": (string)[],"description": string | null,"export_job_id": string | null,"id": string,"issue_log": Json | null,"issued_at": string,"issued_by": string | null,"model_version_id": string,"project_id": string,"rev_no": number,"sent_to": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acknowledged_at"?: string | null,"acknowledged_by"?: string | null,"acknowledged_name"?: string | null,"delta_object_ids"?: (string)[],"description"?: string | null,"export_job_id"?: string | null,"id"?: string,"issue_log"?: Json | null,"issued_at"?: string,"issued_by"?: string | null,"model_version_id": string,"project_id": string,"rev_no": number,"sent_to"?: string,"tenant_id": string
                  }
                  Update: {
                    "acknowledged_at"?: string | null,"acknowledged_by"?: string | null,"acknowledged_name"?: string | null,"delta_object_ids"?: (string)[],"description"?: string | null,"export_job_id"?: string | null,"id"?: string,"issue_log"?: Json | null,"issued_at"?: string,"issued_by"?: string | null,"model_version_id"?: string,"project_id"?: string,"rev_no"?: number,"sent_to"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permit_revision_acknowledged_by_fkey"
      columns: ["acknowledged_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permit_revision_issued_by_fkey"
      columns: ["issued_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permit_revision_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permit_revision_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "permit_revision_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"project": {
                  Row: {
                    "address": string,"archived_at": string | null,"client_name": string | null,"code_edition": string | null,"code_edition_auto": boolean,"code_fields": NonNullable<Json>,"completed_at": string | null,"completed_from": string | null,"created_at": string,"customer_id": string | null,"ezbinder_job_id": string | null,"ezbinder_job_no": string | null,"id": string,"is_benchmark": boolean,"name": string,"open_items_count": number,"original_reopened": boolean,"original_version_id": string | null,"permit_application_date": string | null,"phase_default": string,"property_record_id": string | null,"scope_of_work": string | null,"scope_trades": (string)[],"settings": NonNullable<Json>,"status": string,"submittal_profile_id": string | null,"tenant_id": string,"thumbnail_path": string | null,"type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"archived_at"?: string | null,"client_name"?: string | null,"code_edition"?: string | null,"code_edition_auto"?: boolean,"code_fields"?: NonNullable<Json>,"completed_at"?: string | null,"completed_from"?: string | null,"created_at"?: string,"customer_id"?: string | null,"ezbinder_job_id"?: string | null,"ezbinder_job_no"?: string | null,"id"?: string,"is_benchmark"?: boolean,"name": string,"open_items_count"?: number,"original_reopened"?: boolean,"original_version_id"?: string | null,"permit_application_date"?: string | null,"phase_default"?: string,"property_record_id"?: string | null,"scope_of_work"?: string | null,"scope_trades"?: (string)[],"settings"?: NonNullable<Json>,"status"?: string,"submittal_profile_id"?: string | null,"tenant_id": string,"thumbnail_path"?: string | null,"type": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string,"archived_at"?: string | null,"client_name"?: string | null,"code_edition"?: string | null,"code_edition_auto"?: boolean,"code_fields"?: NonNullable<Json>,"completed_at"?: string | null,"completed_from"?: string | null,"created_at"?: string,"customer_id"?: string | null,"ezbinder_job_id"?: string | null,"ezbinder_job_no"?: string | null,"id"?: string,"is_benchmark"?: boolean,"name"?: string,"open_items_count"?: number,"original_reopened"?: boolean,"original_version_id"?: string | null,"permit_application_date"?: string | null,"phase_default"?: string,"property_record_id"?: string | null,"scope_of_work"?: string | null,"scope_trades"?: (string)[],"settings"?: NonNullable<Json>,"status"?: string,"submittal_profile_id"?: string | null,"tenant_id"?: string,"thumbnail_path"?: string | null,"type"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_customer_fk"
      columns: ["customer_id","tenant_id"]
isOneToOne: false
      referencedRelation: "customer"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "project_original_version_id_fkey"
      columns: ["original_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_submittal_profile_fkey"
      columns: ["submittal_profile_id","tenant_id"]
isOneToOne: false
      referencedRelation: "submittal_profile"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "project_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"project_price_snapshot": {
                  Row: {
                    "captured_at": string,"catalog_item_id": string,"id": string,"project_id": string,"sell_price": number | null,"tenant_id": string,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "captured_at"?: string,"catalog_item_id": string,"id"?: string,"project_id": string,"sell_price"?: number | null,"tenant_id": string,"unit_cost"?: number | null
                  }
                  Update: {
                    "captured_at"?: string,"catalog_item_id"?: string,"id"?: string,"project_id"?: string,"sell_price"?: number | null,"tenant_id"?: string,"unit_cost"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_price_snapshot_catalog_item_id_fkey"
      columns: ["catalog_item_id"]
isOneToOne: false
      referencedRelation: "catalog_item"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_price_snapshot_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "project_price_snapshot_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"project_recent": {
                  Row: {
                    "membership_id": string,"opened_at": string,"project_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "membership_id": string,"opened_at"?: string,"project_id": string,"tenant_id": string
                  }
                  Update: {
                    "membership_id"?: string,"opened_at"?: string,"project_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_recent_membership_id_tenant_id_fkey"
      columns: ["membership_id","tenant_id"]
isOneToOne: false
      referencedRelation: "membership"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "project_recent_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "project_recent_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"property_record": {
                  Row: {
                    "confirmed_by": string | null,"created_at": string,"id": string,"legal_description": string | null,"living_area": number | null,"owner": string | null,"parcel_no": string | null,"source_url": string | null,"tenant_id": string,"updated_at": string,"year_built": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "confirmed_by"?: string | null,"created_at"?: string,"id"?: string,"legal_description"?: string | null,"living_area"?: number | null,"owner"?: string | null,"parcel_no"?: string | null,"source_url"?: string | null,"tenant_id": string,"updated_at"?: string,"year_built"?: number | null
                  }
                  Update: {
                    "confirmed_by"?: string | null,"created_at"?: string,"id"?: string,"legal_description"?: string | null,"living_area"?: number | null,"owner"?: string | null,"parcel_no"?: string | null,"source_url"?: string | null,"tenant_id"?: string,"updated_at"?: string,"year_built"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_record_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_record_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"reference_diff": {
                  Row: {
                    "affected_markup_ids": (string)[],"affected_object_ids": (string)[],"built_at": string | null,"changes": NonNullable<Json>,"created_at": string,"error": string | null,"from_version_id": string,"id": string,"project_id": string,"reference_id": string,"status": string,"tenant_id": string,"to_version_id": string,"tolerance_used": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "affected_markup_ids"?: (string)[],"affected_object_ids"?: (string)[],"built_at"?: string | null,"changes"?: NonNullable<Json>,"created_at"?: string,"error"?: string | null,"from_version_id": string,"id"?: string,"project_id": string,"reference_id": string,"status"?: string,"tenant_id": string,"to_version_id": string,"tolerance_used"?: number | null
                  }
                  Update: {
                    "affected_markup_ids"?: (string)[],"affected_object_ids"?: (string)[],"built_at"?: string | null,"changes"?: NonNullable<Json>,"created_at"?: string,"error"?: string | null,"from_version_id"?: string,"id"?: string,"project_id"?: string,"reference_id"?: string,"status"?: string,"tenant_id"?: string,"to_version_id"?: string,"tolerance_used"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reference_diff_from_version_id_fkey"
      columns: ["from_version_id"]
isOneToOne: false
      referencedRelation: "reference_drawing"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reference_diff_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "reference_diff_reference_id_fkey"
      columns: ["reference_id"]
isOneToOne: false
      referencedRelation: "reference_drawing"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reference_diff_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reference_diff_to_version_id_fkey"
      columns: ["to_version_id"]
isOneToOne: false
      referencedRelation: "reference_drawing"
      referencedColumns: ["id"]
    }
                  ]
                },"reference_drawing": {
                  Row: {
                    "alignment": Json | null,"convert_status": NonNullable<Json>,"created_at": string,"decided_at": string | null,"decision": string | null,"error": string | null,"floor_id": string | null,"id": string,"is_current": boolean,"job_id": string | null,"last_comment_number": number,"layer_state": NonNullable<Json>,"manifest_path": string | null,"not_read": NonNullable<Json>,"project_id": string,"reference_id": string | null,"rev_label": string | null,"source_file_id": string,"source_name": string | null,"status": string,"tenant_id": string,"units": string | null,"updated_at": string,"version_no": number
                  }
                  ComputedFields: never
                  Insert: {
                    "alignment"?: Json | null,"convert_status"?: NonNullable<Json>,"created_at"?: string,"decided_at"?: string | null,"decision"?: string | null,"error"?: string | null,"floor_id"?: string | null,"id"?: string,"is_current"?: boolean,"job_id"?: string | null,"last_comment_number"?: number,"layer_state"?: NonNullable<Json>,"manifest_path"?: string | null,"not_read"?: NonNullable<Json>,"project_id": string,"reference_id"?: string | null,"rev_label"?: string | null,"source_file_id": string,"source_name"?: string | null,"status": string,"tenant_id": string,"units"?: string | null,"updated_at"?: string,"version_no"?: number
                  }
                  Update: {
                    "alignment"?: Json | null,"convert_status"?: NonNullable<Json>,"created_at"?: string,"decided_at"?: string | null,"decision"?: string | null,"error"?: string | null,"floor_id"?: string | null,"id"?: string,"is_current"?: boolean,"job_id"?: string | null,"last_comment_number"?: number,"layer_state"?: NonNullable<Json>,"manifest_path"?: string | null,"not_read"?: NonNullable<Json>,"project_id"?: string,"reference_id"?: string | null,"rev_label"?: string | null,"source_file_id"?: string,"source_name"?: string | null,"status"?: string,"tenant_id"?: string,"units"?: string | null,"updated_at"?: string,"version_no"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "reference_drawing_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reference_drawing_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "reference_drawing_reference_id_fkey"
      columns: ["reference_id"]
isOneToOne: false
      referencedRelation: "reference_drawing"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reference_drawing_source_file_id_fkey"
      columns: ["source_file_id"]
isOneToOne: true
      referencedRelation: "source_file"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reference_drawing_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"camera_view_id": string | null,"charged_at": string | null,"client_ready_at": string | null,"client_ready_by": string | null,"code": string | null,"cost_usd": number | null,"created_at": string,"created_by": string | null,"credit_kind": string | null,"credits": number | null,"design_option_id": string | null,"error_text": string | null,"id": string,"inputs": NonNullable<Json>,"instructions": string | null,"job_id": string | null,"mask": string | null,"model_changed": boolean,"model_checked_at": string | null,"model_version_id": string,"name": string | null,"output_path": string | null,"preview_path": string | null,"previous_render_id": string | null,"price_usd": number | null,"project_id": string,"quality": string | null,"ran_on": string | null,"redo_of": string | null,"render_no": number,"site_photo_id": string | null,"status": string,"style": string | null,"tenant_id": string,"thumb_path": string | null,"tier": string,"updated_at": string,"visible_object_ids": (string)[],"render_out_of_date": boolean | null
                  }
                  ComputedFields: "render_out_of_date"
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"camera_view_id"?: string | null,"charged_at"?: string | null,"client_ready_at"?: string | null,"client_ready_by"?: string | null,"code"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"created_by"?: string | null,"credit_kind"?: string | null,"credits"?: number | null,"design_option_id"?: string | null,"error_text"?: string | null,"id"?: string,"inputs"?: NonNullable<Json>,"instructions"?: string | null,"job_id"?: string | null,"mask"?: string | null,"model_changed"?: boolean,"model_checked_at"?: string | null,"model_version_id": string,"name"?: string | null,"output_path"?: string | null,"preview_path"?: string | null,"previous_render_id"?: string | null,"price_usd"?: number | null,"project_id": string,"quality"?: string | null,"ran_on"?: string | null,"redo_of"?: string | null,"render_no": number,"site_photo_id"?: string | null,"status"?: string,"style"?: string | null,"tenant_id": string,"thumb_path"?: string | null,"tier": string,"updated_at"?: string,"visible_object_ids"?: (string)[]
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"camera_view_id"?: string | null,"charged_at"?: string | null,"client_ready_at"?: string | null,"client_ready_by"?: string | null,"code"?: string | null,"cost_usd"?: number | null,"created_at"?: string,"created_by"?: string | null,"credit_kind"?: string | null,"credits"?: number | null,"design_option_id"?: string | null,"error_text"?: string | null,"id"?: string,"inputs"?: NonNullable<Json>,"instructions"?: string | null,"job_id"?: string | null,"mask"?: string | null,"model_changed"?: boolean,"model_checked_at"?: string | null,"model_version_id"?: string,"name"?: string | null,"output_path"?: string | null,"preview_path"?: string | null,"previous_render_id"?: string | null,"price_usd"?: number | null,"project_id"?: string,"quality"?: string | null,"ran_on"?: string | null,"redo_of"?: string | null,"render_no"?: number,"site_photo_id"?: string | null,"status"?: string,"style"?: string | null,"tenant_id"?: string,"thumb_path"?: string | null,"tier"?: string,"updated_at"?: string,"visible_object_ids"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_camera_view_id_fkey"
      columns: ["camera_view_id"]
isOneToOne: false
      referencedRelation: "camera_view"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_client_ready_by_fkey"
      columns: ["client_ready_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_previous_render_id_fkey"
      columns: ["previous_render_id"]
isOneToOne: false
      referencedRelation: "render"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_project_id_design_option_id_fkey"
      columns: ["project_id","design_option_id"]
isOneToOne: false
      referencedRelation: "model_object"
      referencedColumns: ["project_id","object_id"]
    },{
      foreignKeyName: "render_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "render_redo_of_fkey"
      columns: ["redo_of"]
isOneToOne: false
      referencedRelation: "render"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_allowance": {
                  Row: {
                    "amount_usd": number,"balance_usd": number,"created_at": string,"last_refilled_at": string,"refill_amount_usd": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_usd": number,"balance_usd": number,"created_at"?: string,"last_refilled_at"?: string,"refill_amount_usd": number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_usd"?: number,"balance_usd"?: number,"created_at"?: string,"last_refilled_at"?: string,"refill_amount_usd"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_allowance_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_comment": {
                  Row: {
                    "author_user_id": string | null,"client_name": string | null,"created_at": string,"id": string,"kind": string,"parent_id": string | null,"pin_xy": (number)[] | null,"project_id": string,"render_id": string | null,"resolved": boolean,"sent_package_id": string | null,"sheet_number": string | null,"strokes": Json | null,"tenant_id": string,"text": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_user_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"id"?: string,"kind": string,"parent_id"?: string | null,"pin_xy"?: (number)[] | null,"project_id": string,"render_id"?: string | null,"resolved"?: boolean,"sent_package_id"?: string | null,"sheet_number"?: string | null,"strokes"?: Json | null,"tenant_id": string,"text": string,"updated_at"?: string
                  }
                  Update: {
                    "author_user_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"id"?: string,"kind"?: string,"parent_id"?: string | null,"pin_xy"?: (number)[] | null,"project_id"?: string,"render_id"?: string | null,"resolved"?: boolean,"sent_package_id"?: string | null,"sheet_number"?: string | null,"strokes"?: Json | null,"tenant_id"?: string,"text"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_comment_author_user_id_fkey"
      columns: ["author_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_comment_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "render_comment"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_comment_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "render_comment_render_id_fkey"
      columns: ["render_id"]
isOneToOne: false
      referencedRelation: "render"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_comment_sent_package_id_fkey"
      columns: ["sent_package_id"]
isOneToOne: false
      referencedRelation: "sent_package"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_comment_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_credit": {
                  Row: {
                    "at": string,"cost_usd": number | null,"credits": number,"extra_usd": number,"id": string,"kind": string,"month": string,"render_id": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"cost_usd"?: number | null,"credits": number,"extra_usd"?: number,"id"?: string,"kind": string,"month": string,"render_id"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "at"?: string,"cost_usd"?: number | null,"credits"?: number,"extra_usd"?: number,"id"?: string,"kind"?: string,"month"?: string,"render_id"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_credit_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_link": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string,"id": string,"project_id": string,"render_id": string,"revoked_at": string | null,"tenant_id": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at": string,"id"?: string,"project_id": string,"render_id": string,"revoked_at"?: string | null,"tenant_id": string,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string,"id"?: string,"project_id"?: string,"render_id"?: string,"revoked_at"?: string | null,"tenant_id"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_link_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_link_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "render_link_render_id_fkey"
      columns: ["render_id"]
isOneToOne: false
      referencedRelation: "render"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_link_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_tier_model": {
                  Row: {
                    "cost_usd_per_render": number | null,"created_at": string,"model_id": string,"output_size": string,"provider": string,"tenant_id": string,"tier": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_usd_per_render"?: number | null,"created_at"?: string,"model_id": string,"output_size": string,"provider": string,"tenant_id": string,"tier": string,"updated_at"?: string
                  }
                  Update: {
                    "cost_usd_per_render"?: number | null,"created_at"?: string,"model_id"?: string,"output_size"?: string,"provider"?: string,"tenant_id"?: string,"tier"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_tier_model_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_worker": {
                  Row: {
                    "created_at": string,"gpu_label": string | null,"gpu_memory_gb": number | null,"id": string,"key_hash": string,"last_heartbeat_at": string | null,"last_job_id": string | null,"name": string,"revoked_at": string | null,"routable": boolean,"runner": string | null,"tenant_id": string,"tiers": (string)[],"worker_version": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"gpu_label"?: string | null,"gpu_memory_gb"?: number | null,"id"?: string,"key_hash": string,"last_heartbeat_at"?: string | null,"last_job_id"?: string | null,"name": string,"revoked_at"?: string | null,"routable"?: boolean,"runner"?: string | null,"tenant_id": string,"tiers"?: (string)[],"worker_version"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"gpu_label"?: string | null,"gpu_memory_gb"?: number | null,"id"?: string,"key_hash"?: string,"last_heartbeat_at"?: string | null,"last_job_id"?: string | null,"name"?: string,"revoked_at"?: string | null,"routable"?: boolean,"runner"?: string | null,"tenant_id"?: string,"tiers"?: (string)[],"worker_version"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_worker_last_job_id_fkey"
      columns: ["last_job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_worker_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_worker_setting": {
                  Row: {
                    "local_first": boolean,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "local_first"?: boolean,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "local_first"?: boolean,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_worker_setting_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"render_worker_token": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string,"id": string,"tenant_id": string,"token_hash": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at": string,"id"?: string,"tenant_id": string,"token_hash": string,"used_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string,"id"?: string,"tenant_id"?: string,"token_hash"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "render_worker_token_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "render_worker_token_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"review_item": {
                  Row: {
                    "created_at": string,"id": string,"project_id": string,"resolved_at": string | null,"source": string,"source_ref": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"project_id": string,"resolved_at"?: string | null,"source": string,"source_ref": string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"project_id"?: string,"resolved_at"?: string | null,"source"?: string,"source_ref"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_item_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "review_item_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"revision_change": {
                  Row: {
                    "changed_at": string,"object_id": string,"project_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"object_id": string,"project_id": string,"tenant_id": string
                  }
                  Update: {
                    "changed_at"?: string,"object_id"?: string,"project_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "revision_change_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "revision_change_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"role": {
                  Row: {
                    "created_at": string,"default_permissions": (string)[],"id": string,"name": string,"preset": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"default_permissions"?: (string)[],"id"?: string,"name": string,"preset"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"default_permissions"?: (string)[],"id"?: string,"name"?: string,"preset"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"selection": {
                  Row: {
                    "choice": string,"chosen_at": string,"id": string,"offer_id": string,"project_id": string,"selection_set_id": string | null,"sent_package_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "choice": string,"chosen_at"?: string,"id"?: string,"offer_id": string,"project_id": string,"selection_set_id"?: string | null,"sent_package_id": string,"tenant_id": string
                  }
                  Update: {
                    "choice"?: string,"chosen_at"?: string,"id"?: string,"offer_id"?: string,"project_id"?: string,"selection_set_id"?: string | null,"sent_package_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "selection_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "selection_selection_set_id_fkey"
      columns: ["selection_set_id"]
isOneToOne: false
      referencedRelation: "selection_set"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "selection_sent_package_id_fkey"
      columns: ["sent_package_id"]
isOneToOne: false
      referencedRelation: "sent_package"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "selection_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"selection_offer": {
                  Row: {
                    "choices": (string)[],"created_at": string,"id": string,"kind": string,"label": string | null,"offered_by": string | null,"price_deltas": (number)[],"project_id": string,"status": string,"subject_id": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "choices": (string)[],"created_at"?: string,"id"?: string,"kind": string,"label"?: string | null,"offered_by"?: string | null,"price_deltas": (number)[],"project_id": string,"status"?: string,"subject_id": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "choices"?: (string)[],"created_at"?: string,"id"?: string,"kind"?: string,"label"?: string | null,"offered_by"?: string | null,"price_deltas"?: (number)[],"project_id"?: string,"status"?: string,"subject_id"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "selection_offer_offered_by_fkey"
      columns: ["offered_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "selection_offer_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "selection_offer_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"selection_set": {
                  Row: {
                    "approved_at": string,"approved_tz": string,"id": string,"ip": unknown,"items": NonNullable<Json>,"model_version_id": string,"printed_name": string,"project_id": string,"sent_package_id": string,"signature_path": string,"tenant_id": string,"verified_email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string,"approved_tz": string,"id"?: string,"ip"?: unknown,"items": NonNullable<Json>,"model_version_id": string,"printed_name": string,"project_id": string,"sent_package_id": string,"signature_path": string,"tenant_id": string,"verified_email": string
                  }
                  Update: {
                    "approved_at"?: string,"approved_tz"?: string,"id"?: string,"ip"?: unknown,"items"?: NonNullable<Json>,"model_version_id"?: string,"printed_name"?: string,"project_id"?: string,"sent_package_id"?: string,"signature_path"?: string,"tenant_id"?: string,"verified_email"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "selection_set_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "selection_set_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "selection_set_sent_package_id_fkey"
      columns: ["sent_package_id"]
isOneToOne: true
      referencedRelation: "sent_package"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "selection_set_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"sent_package": {
                  Row: {
                    "created_at": string,"created_by": string | null,"email_sent_at": string | null,"expires_at": string,"id": string,"kind": string,"model_version_id": string,"note": string | null,"project_id": string,"recipients": NonNullable<Json>,"reminder_sent_at": string | null,"renewed_at": string | null,"revoked_at": string | null,"shared": Json | null,"sheet_set_id": string | null,"sheet_set_kind": string | null,"tenant_id": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"email_sent_at"?: string | null,"expires_at": string,"id"?: string,"kind": string,"model_version_id": string,"note"?: string | null,"project_id": string,"recipients": NonNullable<Json>,"reminder_sent_at"?: string | null,"renewed_at"?: string | null,"revoked_at"?: string | null,"shared"?: Json | null,"sheet_set_id"?: string | null,"sheet_set_kind"?: string | null,"tenant_id": string,"token_hash": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"email_sent_at"?: string | null,"expires_at"?: string,"id"?: string,"kind"?: string,"model_version_id"?: string,"note"?: string | null,"project_id"?: string,"recipients"?: NonNullable<Json>,"reminder_sent_at"?: string | null,"renewed_at"?: string | null,"revoked_at"?: string | null,"shared"?: Json | null,"sheet_set_id"?: string | null,"sheet_set_kind"?: string | null,"tenant_id"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sent_package_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sent_package_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: false
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sent_package_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "sent_package_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"sign_in_throttle": {
                  Row: {
                    "at": string,"failed": boolean,"id": string,"key_hash": string,"kind": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"failed"?: boolean,"id"?: string,"key_hash": string,"kind": string
                  }
                  Update: {
                    "at"?: string,"failed"?: boolean,"id"?: string,"key_hash"?: string,"kind"?: string
                  }
                  Relationships: [
                    
                  ]
                },"signup_email_day": {
                  Row: {
                    "alerted_at": string | null,"day": string,"sent": number,"tenant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "alerted_at"?: string | null,"day": string,"sent"?: number,"tenant_id"?: string | null
                  }
                  Update: {
                    "alerted_at"?: string | null,"day"?: string,"sent"?: number,"tenant_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "signup_email_day_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"source_file": {
                  Row: {
                    "content_type": string,"created_at": string,"id": string,"kind": string,"original_name": string,"project_id": string,"scale_calibration": Json | null,"size_bytes": number,"storage_path": string,"supplier_contact_email": string | null,"supplier_name": string | null,"tenant_id": string,"uploaded_at": string | null,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "content_type": string,"created_at"?: string,"id"?: string,"kind": string,"original_name": string,"project_id": string,"scale_calibration"?: Json | null,"size_bytes": number,"storage_path": string,"supplier_contact_email"?: string | null,"supplier_name"?: string | null,"tenant_id": string,"uploaded_at"?: string | null,"uploaded_by"?: string | null
                  }
                  Update: {
                    "content_type"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"original_name"?: string,"project_id"?: string,"scale_calibration"?: Json | null,"size_bytes"?: number,"storage_path"?: string,"supplier_contact_email"?: string | null,"supplier_name"?: string | null,"tenant_id"?: string,"uploaded_at"?: string | null,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "source_file_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "source_file_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "source_file_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"submittal_profile": {
                  Row: {
                    "archived_at": string | null,"bookmarks": boolean,"created_at": string,"department": string,"export_unsigned": boolean,"file_split": string,"flatten": boolean,"id": string,"is_default": boolean,"max_file_mb": number | null,"min_scale_in_per_ft": number | null,"naming_max_length": number | null,"naming_template": string,"naming_upper": boolean,"required_notes": (string)[],"resubmittal_mode": string,"revision_naming": string,"sheet_size": string,"signer": string,"stamp_box_height_in": number,"stamp_box_position": string,"stamp_box_width_in": number,"submittal_type": string,"tenant_id": string,"toc_sheet": boolean,"transmittal": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"bookmarks"?: boolean,"created_at"?: string,"department": string,"export_unsigned"?: boolean,"file_split"?: string,"flatten"?: boolean,"id"?: string,"is_default"?: boolean,"max_file_mb"?: number | null,"min_scale_in_per_ft"?: number | null,"naming_max_length"?: number | null,"naming_template"?: string,"naming_upper"?: boolean,"required_notes"?: (string)[],"resubmittal_mode"?: string,"revision_naming"?: string,"sheet_size"?: string,"signer"?: string,"stamp_box_height_in"?: number,"stamp_box_position"?: string,"stamp_box_width_in"?: number,"submittal_type"?: string,"tenant_id": string,"toc_sheet"?: boolean,"transmittal"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"bookmarks"?: boolean,"created_at"?: string,"department"?: string,"export_unsigned"?: boolean,"file_split"?: string,"flatten"?: boolean,"id"?: string,"is_default"?: boolean,"max_file_mb"?: number | null,"min_scale_in_per_ft"?: number | null,"naming_max_length"?: number | null,"naming_template"?: string,"naming_upper"?: boolean,"required_notes"?: (string)[],"resubmittal_mode"?: string,"revision_naming"?: string,"sheet_size"?: string,"signer"?: string,"stamp_box_height_in"?: number,"stamp_box_position"?: string,"stamp_box_width_in"?: number,"submittal_type"?: string,"tenant_id"?: string,"toc_sheet"?: boolean,"transmittal"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "submittal_profile_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier": {
                  Row: {
                    "archived_at": string | null,"contact_name": string | null,"created_at": string,"default_lead_time_days": number | null,"email": string | null,"id": string,"name": string,"phone": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"contact_name"?: string | null,"created_at"?: string,"default_lead_time_days"?: number | null,"email"?: string | null,"id"?: string,"name": string,"phone"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"contact_name"?: string | null,"created_at"?: string,"default_lead_time_days"?: number | null,"email"?: string | null,"id"?: string,"name"?: string,"phone"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_finish": {
                  Row: {
                    "applied_at": string | null,"catalog_item_id": string,"confirmed_at": string,"confirmed_by": string | null,"id": string,"kind": string,"project_id": string,"source_file_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "applied_at"?: string | null,"catalog_item_id": string,"confirmed_at"?: string,"confirmed_by"?: string | null,"id"?: string,"kind": string,"project_id": string,"source_file_id": string,"tenant_id": string
                  }
                  Update: {
                    "applied_at"?: string | null,"catalog_item_id"?: string,"confirmed_at"?: string,"confirmed_by"?: string | null,"id"?: string,"kind"?: string,"project_id"?: string,"source_file_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_finish_catalog_item_id_fkey"
      columns: ["catalog_item_id"]
isOneToOne: false
      referencedRelation: "catalog_item"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_finish_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_finish_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "supplier_finish_source_file_id_fkey"
      columns: ["source_file_id"]
isOneToOne: false
      referencedRelation: "source_file"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_finish_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_flag": {
                  Row: {
                    "id": string,"markup_id": string,"note": string,"project_id": string,"sent_at": string,"sent_by": string | null,"sent_package_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"markup_id": string,"note": string,"project_id": string,"sent_at"?: string,"sent_by"?: string | null,"sent_package_id": string,"tenant_id": string
                  }
                  Update: {
                    "id"?: string,"markup_id"?: string,"note"?: string,"project_id"?: string,"sent_at"?: string,"sent_by"?: string | null,"sent_package_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_flag_markup_id_fkey"
      columns: ["markup_id"]
isOneToOne: false
      referencedRelation: "markup"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_flag_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "supplier_flag_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_flag_sent_package_id_fkey"
      columns: ["sent_package_id"]
isOneToOne: false
      referencedRelation: "sent_package"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_flag_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"supplier_suggestion_outcome": {
                  Row: {
                    "app_user_id": string | null,"created_at": string,"id": string,"job_id": string,"outcome": string,"project_id": string,"suggestion_index": number,"tag_id": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_user_id"?: string | null,"created_at"?: string,"id"?: string,"job_id": string,"outcome": string,"project_id": string,"suggestion_index": number,"tag_id"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "app_user_id"?: string | null,"created_at"?: string,"id"?: string,"job_id"?: string,"outcome"?: string,"project_id"?: string,"suggestion_index"?: number,"tag_id"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplier_suggestion_outcome_app_user_id_fkey"
      columns: ["app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_suggestion_outcome_job_id_fkey"
      columns: ["job_id"]
isOneToOne: false
      referencedRelation: "job"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_suggestion_outcome_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "supplier_suggestion_outcome_tag_id_fkey"
      columns: ["tag_id"]
isOneToOne: false
      referencedRelation: "markup"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "supplier_suggestion_outcome_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"surface_approval": {
                  Row: {
                    "approved_at": string,"id": string,"object_id": string,"project_id": string,"selection_id": string,"sent_package_id": string,"slot_key": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string,"id"?: string,"object_id": string,"project_id": string,"selection_id": string,"sent_package_id": string,"slot_key": string,"tenant_id": string
                  }
                  Update: {
                    "approved_at"?: string,"id"?: string,"object_id"?: string,"project_id"?: string,"selection_id"?: string,"sent_package_id"?: string,"slot_key"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "surface_approval_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "surface_approval_sent_package_id_fkey"
      columns: ["sent_package_id"]
isOneToOne: false
      referencedRelation: "sent_package"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "surface_approval_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"sync_conflict": {
                  Row: {
                    "base_seq": number,"created_at": string,"data": Json | null,"deleted": boolean,"id": string,"object_id": string,"project_id": string,"reason": string,"schema_version": number | null,"tenant_id": string,"type": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base_seq": number,"created_at"?: string,"data"?: Json | null,"deleted": boolean,"id"?: string,"object_id": string,"project_id": string,"reason": string,"schema_version"?: number | null,"tenant_id": string,"type"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "base_seq"?: number,"created_at"?: string,"data"?: Json | null,"deleted"?: boolean,"id"?: string,"object_id"?: string,"project_id"?: string,"reason"?: string,"schema_version"?: number | null,"tenant_id"?: string,"type"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sync_conflict_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "sync_conflict_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sync_conflict_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    }
                  ]
                },"takeoff": {
                  Row: {
                    "computed_at": string,"id": string,"lines": NonNullable<Json>,"model_version_id": string,"project_id": string,"schema_version": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "computed_at"?: string,"id"?: string,"lines": NonNullable<Json>,"model_version_id": string,"project_id": string,"schema_version": number,"tenant_id": string
                  }
                  Update: {
                    "computed_at"?: string,"id"?: string,"lines"?: NonNullable<Json>,"model_version_id"?: string,"project_id"?: string,"schema_version"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "takeoff_model_version_id_fkey"
      columns: ["model_version_id"]
isOneToOne: true
      referencedRelation: "model_version"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "takeoff_project_id_tenant_id_fkey"
      columns: ["project_id","tenant_id"]
isOneToOne: false
      referencedRelation: "project"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "takeoff_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant": {
                  Row: {
                    "billing_exempt": boolean,"code_edition": string | null,"contact": NonNullable<Json>,"created_at": string,"defaults": NonNullable<Json>,"id": string,"license_no": string | null,"logo_path": string | null,"name": string,"onboarding_step": string | null,"terms_accepted_at": string | null,"title_block": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_exempt"?: boolean,"code_edition"?: string | null,"contact"?: NonNullable<Json>,"created_at"?: string,"defaults"?: NonNullable<Json>,"id"?: string,"license_no"?: string | null,"logo_path"?: string | null,"name": string,"onboarding_step"?: string | null,"terms_accepted_at"?: string | null,"title_block"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "billing_exempt"?: boolean,"code_edition"?: string | null,"contact"?: NonNullable<Json>,"created_at"?: string,"defaults"?: NonNullable<Json>,"id"?: string,"license_no"?: string | null,"logo_path"?: string | null,"name"?: string,"onboarding_step"?: string | null,"terms_accepted_at"?: string | null,"title_block"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"translation": {
                  Row: {
                    "created_at": string,"drafted_at": string | null,"id": string,"number_mismatch": boolean | null,"phrase_en": string,"tenant_id": string,"text_es": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"drafted_at"?: string | null,"id"?: string,"number_mismatch"?: boolean | null,"phrase_en": string,"tenant_id": string,"text_es"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"drafted_at"?: string | null,"id"?: string,"number_mismatch"?: boolean | null,"phrase_en"?: string,"tenant_id"?: string,"text_es"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "translation_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"user_ai_key": {
                  Row: {
                    "app_user_id": string,"ciphertext": string,"created_at": string,"last4": string,"secret_version": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "app_user_id": string,"ciphertext": string,"created_at"?: string,"last4": string,"secret_version": number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "app_user_id"?: string,"ciphertext"?: string,"created_at"?: string,"last4"?: string,"secret_version"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_ai_key_app_user_id_fkey"
      columns: ["app_user_id"]
isOneToOne: false
      referencedRelation: "app_user"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_ai_key_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                },"user_permission": {
                  Row: {
                    "granted": boolean,"membership_id": string,"permission_key": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted": boolean,"membership_id": string,"permission_key": string,"tenant_id": string
                  }
                  Update: {
                    "granted"?: boolean,"membership_id"?: string,"permission_key"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_permission_membership_id_tenant_id_fkey"
      columns: ["membership_id","tenant_id"]
isOneToOne: false
      referencedRelation: "membership"
      referencedColumns: ["id","tenant_id"]
    },{
      foreignKeyName: "user_permission_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenant"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "library_usage": {
                  Row: {
                    "kind": string | null,"library_id": string | null,"projects": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "accept_code_warning":
{ Args: { "p_note": string,"p_object": string,"p_rule": string,"p_run": string }; Returns: Json
                           },
"accept_invite":
{ Args: { "p_ip"?: unknown,"p_token_sha256": string }; Returns: Json
                           },
"acquire_edit_lock":
{ Args: { "p_device_id": string,"p_ip"?: unknown,"p_project": string }; Returns: Json
                           },
"add_client_comment":
{ Args: { "p_parent": string,"p_render": string,"p_sheet": string,"p_strokes"?: Json,"p_text": string,"p_token_hash": string,"p_x": number,"p_y": number }; Returns: Json
                           },
"add_company_selection":
{ Args: { "p_data": Json,"p_id": string,"p_kind": string,"p_name": string }; Returns: {
              "created_at": string,
"data": NonNullable<Json>,
"id": string,
"kind": string,
"name": string,
"project_id": string | null,
"source_selection_id": string | null,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "material_selection"
        isOneToOne: true
        isSetofReturn: false
      } },
"add_edge_profile":
{ Args: { "p_name": string,"p_radius": number,"p_svg": string,"p_thickness": number }; Returns: {
              "created_at": string,
"id": string,
"key": string,
"name": string,
"position": number,
"radius": number | null,
"section_svg": string,
"tenant_id": string,
"thickness": number | null,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "edge_profile"
        isOneToOne: false
        isSetofReturn: true
      } },
"add_field_task":
{ Args: { "p_phase": string,"p_phase_position": number,"p_project": string,"p_room": string,"p_room_id": string,"p_text": string }; Returns: string
                           },
"add_markup":
{ Args: { "p_geometry": Json,"p_kind": string,"p_lock_epoch": number,"p_project": string,"p_reference": string,"p_text": string }; Returns: Json
                           },
"add_plan_sketch":
{ Args: { "p_floor": string,"p_geometry": Json,"p_lock_epoch": number,"p_project": string }; Returns: Json
                           },
"add_supplier_tag":
{ Args: { "p_code": string,"p_geometry": Json,"p_lock_epoch": number,"p_project": string,"p_source_file": string,"p_view": number }; Returns: Json
                           },
"approve_selection_set":
{ Args: { "p_email": string,"p_ip": unknown,"p_ip_key"?: string,"p_printed_name": string,"p_set_id": string,"p_token_hash": string,"p_tz": string }; Returns: Json
                           },
"approve_surface":
{ Args: { "p_object": string,"p_slot": string,"p_token_hash": string }; Returns: Json
                           },
"archive_project":
{ Args: { "p_project": string }; Returns: Json
                           },
"archive_submittal_profile":
{ Args: { "p_archived": boolean,"p_id": string }; Returns: boolean
                           },
"attach_permit_revision_export":
{ Args: { "p_job": string,"p_revision": string }; Returns: undefined
                           },
"billing_apply_subscription":
{ Args: { "p_customer": string,"p_event_created": string,"p_event_id": string,"p_event_type": string,"p_period_end": string,"p_seats": number,"p_status": string,"p_subscription": string,"p_trial_ends_at": string }; Returns: string
                           },
"billing_gate":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"billing_seat_sync_read":
{ Args: { "p_tenant": string }; Returns: Json
                           },
"billing_seats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"billing_set_office_seats":
{ Args: { "p_seats": number,"p_tenant": string }; Returns: undefined
                           },
"billing_start_trial":
{ Args: { "p_customer": string,"p_subscription": string,"p_tenant": string,"p_trial_ends_at": string }; Returns: undefined
                           },
"cancel_edit_request":
{ Args: { "p_ip"?: unknown,"p_project": string }; Returns: Json
                           },
"cancel_field_measure_request":
{ Args: { "p_project": string }; Returns: Json
                           },
"cancel_import":
{ Args: { "p_job": string,"p_project": string }; Returns: Json
                           },
"cancel_invite":
{ Args: { "p_ip"?: unknown,"p_membership_id": string }; Returns: Json
                           },
"carry_code_check_acceptances":
{ Args: { "p_run": string }; Returns: number
                           },
"catalog_settings_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "items": number,"key": string,"kind": string
            }[]
                           },
"choose_selection":
{ Args: { "p_choice": string,"p_offer": string,"p_token_hash": string }; Returns: Json
                           },
"claim_tunnel_alert_digest":
{ Args: Record<PropertyKey, never>; Returns: {
              "alert_id": string,"claim": string,"first_seen_at": string,"occurrences": number,"ref": string,"source": string,"title": string
            }[]
                           },
"client_comments":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"client_link_take":
{ Args: { "p_events": number,"p_ip_key": string }; Returns: boolean
                           },
"client_option_groups":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"client_option_snapshot_readable":
{ Args: { "p_name": string }; Returns: boolean
                           },
"client_page":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"client_render_object_readable":
{ Args: { "p_bucket": string,"p_name": string }; Returns: boolean
                           },
"client_renders":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"client_selections_pdf":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"client_sheet_object_readable":
{ Args: { "p_name": string }; Returns: boolean
                           },
"client_sheets":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"client_surface_image_readable":
{ Args: { "p_name": string }; Returns: boolean
                           },
"client_surfaces":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"complete_project":
{ Args: { "p_project": string }; Returns: Json
                           },
"confirm_supplier_finish":
{ Args: { "p_applied": boolean,"p_item": string,"p_job": string,"p_kind": string,"p_lock_epoch": number,"p_project": string }; Returns: Json
                           },
"confirm_supplier_suggestion":
{ Args: { "p_code": string,"p_index": number,"p_job": string,"p_lock_epoch": number,"p_project": string }; Returns: Json
                           },
"copy_design_option_cost_lines":
{ Args: { "p_from": string,"p_lock_epoch": number,"p_project": string,"p_to": string }; Returns: Json
                           },
"count_projects":
{ Args: { "p_search"?: string }; Returns: Json
                           },
"create_benchmark_project":
{ Args: { "p_changes": Json }; Returns: Json
                           },
"create_checkpoint":
{ Args: { "p_project": string }; Returns: string
                           },
"create_field_measure_import":
{ Args: { "p_change": string,"p_items": Json,"p_project": string }; Returns: Json
                           },
"create_invite":
{ Args: { "p_email": string,"p_ip"?: unknown,"p_language": string,"p_name": string,"p_role_id": string,"p_scope": string,"p_secret": string,"p_token_sha256": string }; Returns: Json
                           },
"create_project":
{ Args: { "p_address": string,"p_customer_id": string,"p_defaults"?: Json,"p_foreman_membership_id"?: string,"p_ip"?: unknown,"p_name": string,"p_permit_application_date"?: string,"p_scope_of_work": string,"p_scope_trades"?: (string)[],"p_type": string }; Returns: {
              "project_id": string,"tenant_id": string
            }[]
                           },
"create_project_with_objects":
{ Args: { "p_address": string,"p_customer_id": string,"p_defaults"?: Json,"p_foreman_membership_id"?: string,"p_ip"?: unknown,"p_name": string,"p_objects": Json,"p_permit_application_date"?: string,"p_scope_of_work": string,"p_scope_trades"?: (string)[],"p_type": string }; Returns: {
              "project_id": string,"tenant_id": string
            }[]
                           },
"create_render_comment":
{ Args: { "p_render": string,"p_text": string,"p_x": number,"p_y": number }; Returns: Json
                           },
"create_render_link":
{ Args: { "p_email": boolean,"p_project": string,"p_render": string,"p_token_hash": string }; Returns: Json
                           },
"create_role":
{ Args: { "p_granted": (string)[],"p_ip"?: unknown,"p_name": string }; Returns: Json
                           },
"create_submittal_profile":
{ Args: { "p_department": string,"p_source"?: string }; Returns: {
              "archived_at": string | null,
"bookmarks": boolean,
"created_at": string,
"department": string,
"export_unsigned": boolean,
"file_split": string,
"flatten": boolean,
"id": string,
"is_default": boolean,
"max_file_mb": number | null,
"min_scale_in_per_ft": number | null,
"naming_max_length": number | null,
"naming_template": string,
"naming_upper": boolean,
"required_notes": (string)[],
"resubmittal_mode": string,
"revision_naming": string,
"sheet_size": string,
"signer": string,
"stamp_box_height_in": number,
"stamp_box_position": string,
"stamp_box_width_in": number,
"submittal_type": string,
"tenant_id": string,
"toc_sheet": boolean,
"transmittal": boolean,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "submittal_profile"
        isOneToOne: false
        isSetofReturn: true
      } },
"current_app_user_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_permissions":
{ Args: Record<PropertyKey, never>; Returns: {
              "listed_project_ids": (string)[],"membership_id": string,"permission_keys": (string)[],"project_scope": string
            }[]
                           },
"current_user_has_password":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"deactivate_member":
{ Args: { "p_ip"?: unknown,"p_membership_id": string }; Returns: Json
                           },
"decide_field_measurement":
{ Args: { "p_decision": string,"p_lock_epoch": number,"p_measurement": string,"p_note": string,"p_object": string,"p_project": string }; Returns: Json
                           },
"decide_price_check":
{ Args: { "p_accept": boolean,"p_check": string }; Returns: {
              "catalog_item_id": string,"discontinued": boolean,"price_changed": boolean,"project_id": string,"tenant_id": string
            }[]
                           },
"decide_reference_version":
{ Args: { "p_decision": string,"p_project": string,"p_version": string }; Returns: undefined
                           },
"delete_company_selection":
{ Args: { "p_id": string }; Returns: boolean
                           },
"delete_edge_profile":
{ Args: { "p_id": string }; Returns: string
                           },
"delete_field_task":
{ Args: { "p_project": string,"p_task": string }; Returns: undefined
                           },
"delete_finish_offer":
{ Args: { "p_offer": string,"p_project": string }; Returns: boolean
                           },
"delete_markup":
{ Args: { "p_lock_epoch": number,"p_markup": string,"p_project": string }; Returns: Json
                           },
"delete_my_ai_key":
{ Args: Record<PropertyKey, never>; Returns: {
              "deleted": boolean,"last4": string
            }[]
                           },
"delete_my_sync_conflict":
{ Args: { "p_id": string }; Returns: boolean
                           },
"delete_project":
{ Args: { "p_confirm_name": string,"p_ip"?: unknown,"p_project": string }; Returns: Json
                           },
"delete_render_comment":
{ Args: { "p_comment": string }; Returns: Json
                           },
"delete_role":
{ Args: { "p_ip"?: unknown,"p_role_id": string }; Returns: Json
                           },
"delete_submittal_profile":
{ Args: { "p_id": string }; Returns: number
                           },
"design_option_send_status":
{ Args: { "p_project": string }; Returns: Json
                           },
"device_render_uploaded":
{ Args: { "p_render": string }; Returns: Json
                           },
"discard_field_action":
{ Args: { "p_id": string,"p_kind": string,"p_project": string }; Returns: Json
                           },
"edge_profile_library":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,
"id": string,
"key": string,
"name": string,
"position": number,
"radius": number | null,
"section_svg": string,
"tenant_id": string,
"thickness": number | null,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "edge_profile"
        isOneToOne: false
        isSetofReturn: true
      } },
"edge_profile_usage":
{ Args: Record<PropertyKey, never>; Returns: {
              "profile_id": string,"projects": number,"tops": number
            }[]
                           },
"edit_code_rule":
{ Args: { "p_note": string,"p_rule_id": string,"p_section_next": string }; Returns: {
              "created_at": string,
"id": string,
"note": string | null,
"rule_id": string,
"section_next_override": string | null,
"tenant_id": string,
"updated_at": string,
"verified_at": string | null,
"verified_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "code_rule_review"
        isOneToOne: false
        isSetofReturn: true
      } },
"edit_field_task":
{ Args: { "p_project": string,"p_task": string,"p_text": string }; Returns: Json
                           },
"edit_markup_comment":
{ Args: { "p_markup": string,"p_project": string,"p_text": string }; Returns: undefined
                           },
"enqueue_job":
{ Args: { "p_kind": string,"p_max_attempts": number,"p_payload": Json,"p_project_id": string,"p_run_after"?: string }; Returns: string
                           },
"enqueue_version_cleanup":
{ Args: { "p_now"?: string }; Returns: number
                           },
"error_tunnel_take":
{ Args: { "p_events": number,"p_ip_key": string }; Returns: boolean
                           },
"fail_device_render":
{ Args: { "p_render": string }; Returns: Json
                           },
"field_pack_keynotes_es":
{ Args: { "p_issue": string }; Returns: {
              "phrase_en": string,"text_es": string
            }[]
                           },
"field_task_office_check":
{ Args: { "p_project": string }; Returns: string
                           },
"finish_company_signup":
{ Args: { "p_customer": string,"p_subscription": string,"p_token_sha256": string,"p_trial_ends_at": string }; Returns: Json
                           },
"finish_import":
{ Args: { "p_job": string,"p_objects": Json,"p_project": string }; Returns: Json
                           },
"flag_supplier_mismatch":
{ Args: { "p_expiry_days": number,"p_note": string,"p_project": string,"p_tag": string,"p_token_hash": string }; Returns: Json
                           },
"freeze_send_surfaces":
{ Args: { "p_sent_package": string,"p_surfaces": Json }; Returns: Json
                           },
"get_my_ai_key":
{ Args: Record<PropertyKey, never>; Returns: {
              "app_user_id": string,"ciphertext": string,"last4": string,"secret_version": number,"tenant_id": string
            }[]
                           },
"health":
{ Args: Record<PropertyKey, never>; Returns: {
              "schema_version": string,"status": string
            }[]
                           },
"invite_code_take":
{ Args: { "p_email": string }; Returns: Json
                           },
"invite_link_secret":
{ Args: { "p_membership_id": string }; Returns: Json
                           },
"invite_links_for_viewer":
{ Args: { "p_membership_ids": (string)[] }; Returns: Json
                           },
"invite_status":
{ Args: { "p_token_sha256": string }; Returns: Json
                           },
"issue_field_pack":
{ Args: { "p_ip"?: unknown,"p_project": string }; Returns: Json
                           },
"issue_permit_set":
{ Args: { "p_acknowledged"?: boolean,"p_description"?: string,"p_electrical"?: Json,"p_ip"?: unknown,"p_issue_log"?: Json,"p_project": string,"p_sheet_set"?: Json }; Returns: Json
                           },
"job_claim":
{ Args: { "p_lease_seconds": number,"p_only_tenant"?: string,"p_run_id": string }; Returns: {
              "attempts": number,
"created_at": string,
"created_by": string | null,
"error": string | null,
"finished_at": string | null,
"id": string,
"kind": string,
"lease_expires_at": string | null,
"max_attempts": number,
"payload": NonNullable<Json>,
"progress": number,
"project_id": string | null,
"result": Json | null,
"run_after": string,
"run_id": string | null,
"started_at": string | null,
"state": Json | null,
"status": string,
"tenant_id": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "job"
        isOneToOne: false
        isSetofReturn: true
      } },
"job_complete":
{ Args: { "p_job_id": string,"p_result": Json,"p_run_id": string }; Returns: boolean
                           },
"job_continue":
{ Args: { "p_job_id": string,"p_run_id": string,"p_state": Json }; Returns: boolean
                           },
"job_fail":
{ Args: { "p_error": string,"p_job_id": string,"p_retry_after_ms": number,"p_run_id": string }; Returns: boolean
                           },
"job_fail_expired":
{ Args: { "p_only_tenant"?: string }; Returns: {
              "attempts": number,
"created_at": string,
"created_by": string | null,
"error": string | null,
"finished_at": string | null,
"id": string,
"kind": string,
"lease_expires_at": string | null,
"max_attempts": number,
"payload": NonNullable<Json>,
"progress": number,
"project_id": string | null,
"result": Json | null,
"run_after": string,
"run_id": string | null,
"started_at": string | null,
"state": Json | null,
"status": string,
"tenant_id": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "job"
        isOneToOne: false
        isSetofReturn: true
      } },
"job_progress":
{ Args: { "p_job_id": string,"p_progress": number,"p_run_id": string }; Returns: boolean
                           },
"link_app_user":
{ Args: Record<PropertyKey, never>; Returns: {
              "accepted_membership_id": string,"accepted_tenant_id": string,"app_user_id": string,"has_access": boolean
            }[]
                           },
"link_supplier_tag":
{ Args: { "p_box": string,"p_lock_epoch": number,"p_project": string,"p_tag": string }; Returns: Json
                           },
"list_benchmark_runs":
{ Args: { "p_page": number }; Returns: Json
                           },
"list_customers":
{ Args: { "p_archived": boolean,"p_page": number,"p_search": string }; Returns: Json
                           },
"list_foreman_candidates":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_my_sync_conflicts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_notifications":
{ Args: { "p_before_created_at": string,"p_before_id": string }; Returns: Json
                           },
"list_project_history":
{ Args: { "p_page": number,"p_project": string }; Returns: {
              "action": string,"actor_name": string,"at": string,"id": string,"object_id": string,"object_type": string
            }[]
                           },
"list_project_lock_holders":
{ Args: { "p_project_ids": (string)[] }; Returns: Json
                           },
"list_project_purge_files":
{ Args: { "p_limit": number,"p_project": string,"p_tenant": string }; Returns: {
              "bucket_id": string,"name": string
            }[]
                           },
"list_projects":
{ Args: { "p_after"?: Json,"p_search"?: string,"p_sort": string,"p_status"?: string }; Returns: Json
                           },
"list_recent_projects":
{ Args: { "p_exclude"?: string,"p_limit": number }; Returns: Json
                           },
"list_roles":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_scope_projects":
{ Args: { "p_search"?: string }; Returns: Json
                           },
"list_share_links":
{ Args: { "p_project": string }; Returns: Json
                           },
"list_users":
{ Args: { "p_page": number,"p_search": string }; Returns: Json
                           },
"log_event":
{ Args: { "p_action": string,"p_details": Json,"p_ip": unknown,"p_object_id": string,"p_object_type": string,"p_tenant_id": string }; Returns: undefined
                           },
"mark_all_notifications_read":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"mark_code_rule_verified":
{ Args: { "p_note": string,"p_rule_id": string }; Returns: {
              "created_at": string,
"id": string,
"note": string | null,
"rule_id": string,
"section_next_override": string | null,
"tenant_id": string,
"updated_at": string,
"verified_at": string | null,
"verified_by": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "code_rule_review"
        isOneToOne: false
        isSetofReturn: true
      } },
"mark_send_allowance_summary":
{ Args: { "p_sent_package": string }; Returns: undefined
                           },
"mark_sent_package_emailed":
{ Args: { "p_sent_package": string }; Returns: boolean
                           },
"mark_supplier_flag_emailed":
{ Args: { "p_sent_package": string }; Returns: boolean
                           },
"member_scope":
{ Args: { "p_membership_id": string }; Returns: Json
                           },
"move_field_task":
{ Args: { "p_position": number,"p_project": string,"p_task": string }; Returns: undefined
                           },
"name_snapshot":
{ Args: { "p_name": string,"p_project": string,"p_version": string }; Returns: Json
                           },
"notify_import_ready":
{ Args: { "p_job": string,"p_tenant": string }; Returns: string
                           },
"onboarding_advance":
{ Args: { "p_step": string }; Returns: Json
                           },
"open_notification":
{ Args: { "p_id": string }; Returns: {
              "link": string,"project_id": string,"project_state": string
            }[]
                           },
"owner_password_target":
{ Args: { "p_membership_id": string }; Returns: Json
                           },
"project_selection_offers":
{ Args: { "p_project": string }; Returns: Json
                           },
"project_selections":
{ Args: { "p_project": string }; Returns: Json
                           },
"project_selections_pdf":
{ Args: { "p_project": string }; Returns: Json
                           },
"project_surface_approvals":
{ Args: { "p_project": string }; Returns: Json
                           },
"publish_field_tasks":
{ Args: { "p_ids": (string)[],"p_project": string }; Returns: number
                           },
"queue_render":
{ Args: { "p_render": string }; Returns: Json
                           },
"reactivate_member":
{ Args: { "p_ip"?: unknown,"p_membership_id": string }; Returns: Json
                           },
"read_edit_lock":
{ Args: { "p_project": string }; Returns: Json
                           },
"record_ai_usage":
{ Args: { "p_cost_usd": number,"p_model": string }; Returns: undefined
                           },
"record_benchmark_run":
{ Args: { "p_app_version": string,"p_device": Json,"p_results": Json }; Returns: string
                           },
"record_code_check_run":
{ Args: { "p_edition": string,"p_model_version": string,"p_project": string,"p_warnings": Json }; Returns: string
                           },
"record_error_alert":
{ Args: { "p_fingerprint": string,"p_kind": string,"p_project_id": string,"p_ref": string,"p_source": string,"p_tenant_id": string,"p_title": string }; Returns: {
              "alert_id": string,"capped": boolean,"email_claim": string,"is_new": boolean
            }[]
                           },
"record_member_password_set":
{ Args: { "p_ip"?: unknown,"p_membership_id": string }; Returns: Json
                           },
"record_project_open":
{ Args: { "p_project": string }; Returns: undefined
                           },
"record_sync_conflicts":
{ Args: { "p_changes": Json,"p_payload": Json,"p_project": string }; Returns: Json
                           },
"release_ai_assistant_slot":
{ Args: { "p_slot_id": string }; Returns: undefined
                           },
"release_edit_lock":
{ Args: { "p_ip"?: unknown,"p_lock_epoch"?: number,"p_project": string,"p_reason": string }; Returns: Json
                           },
"release_error_alert_email":
{ Args: { "p_alert_id": string,"p_claim": string }; Returns: boolean
                           },
"release_tunnel_alert_digest":
{ Args: { "p_claim": string }; Returns: number
                           },
"remove_member":
{ Args: { "p_ip"?: unknown,"p_membership_id": string }; Returns: Json
                           },
"rename_project":
{ Args: { "p_name": string,"p_project": string }; Returns: Json
                           },
"render_allowance_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"render_credit_assign":
{ Args: { "p_confirm_extra": boolean,"p_redo_of": string,"p_renders": (string)[] }; Returns: Json
                           },
"render_credit_quote":
{ Args: { "p_count": number,"p_redo_of": string,"p_tier": string }; Returns: Json
                           },
"render_credit_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"render_extra_usage_read":
{ Args: { "p_render": string,"p_tenant": string }; Returns: Json
                           },
"render_link_object_readable":
{ Args: { "p_name": string }; Returns: boolean
                           },
"render_out_of_date":
{ Args: { "r": Omit<Database["public"]['Tables']["render"]['Row'], Database["public"]['Tables']["render"]['ComputedFields']> }; Returns: boolean
                           },
"render_worker_claim":
{ Args: { "p_key_hash": string }; Returns: {
              "inputs": Json,"instructions": string,"job_id": string,"lease_seconds": number,"mask": string,"project_id": string,"render_id": string,"run_id": string,"style": string,"tenant_id": string,"tier": string
            }[]
                           },
"render_worker_complete":
{ Args: { "p_job": string,"p_key_hash": string,"p_run": string }; Returns: {
              "project_id": string,"render_id": string,"tenant_id": string
            }[]
                           },
"render_worker_connect":
{ Args: { "p_token_hash": string }; Returns: {
              "expires_at": string,"revoked": boolean
            }[]
                           },
"render_worker_exchange":
{ Args: { "p_key_hash": string,"p_name": string,"p_token_hash": string }; Returns: {
              "company": string,"worker_id": string
            }[]
                           },
"render_worker_fail":
{ Args: { "p_code": string,"p_job": string,"p_key_hash": string,"p_run": string }; Returns: string
                           },
"render_worker_heartbeat":
{ Args: { "p_gpu_label": string,"p_gpu_memory_gb": number,"p_job"?: string,"p_key_hash": string,"p_routable": boolean,"p_run"?: string,"p_runner": string,"p_tiers": (string)[],"p_worker_version": string }; Returns: {
              "lease_extended": boolean,"timeout_seconds": number
            }[]
                           },
"render_worker_offline":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"render_worker_revoke":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"render_worker_summary":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"render_worker_waiting":
{ Args: { "p_project": string }; Returns: boolean
                           },
"renew_share_link":
{ Args: { "p_expiry_days": number,"p_ip"?: unknown,"p_sent_package": string }; Returns: Json
                           },
"reopen_field_measure_session":
{ Args: { "p_project": string }; Returns: Json
                           },
"reopen_original_layout":
{ Args: { "p_project": string }; Returns: Json
                           },
"reopen_project":
{ Args: { "p_project": string }; Returns: Json
                           },
"reply_render_comment":
{ Args: { "p_parent": string,"p_text": string }; Returns: Json
                           },
"request_context":
{ Args: Record<PropertyKey, never>; Returns: {
              "app_user_id": string,"listed_project_ids": (string)[],"membership_id": string,"permission_keys": (string)[],"project_scope": string,"tenant_id": string
            }[]
                           },
"request_edit_lock":
{ Args: { "p_ip"?: unknown,"p_minutes": number,"p_project": string }; Returns: Json
                           },
"request_field_measure":
{ Args: { "p_membership": string,"p_project": string }; Returns: Json
                           },
"request_reference_diff":
{ Args: { "p_from": string,"p_project": string,"p_to": string }; Returns: {
              "diff_id": string,"queued": boolean,"status": string
            }[]
                           },
"request_render":
{ Args: { "p_camera_view"?: string,"p_design_option"?: string,"p_inputs"?: Json,"p_instructions"?: string,"p_name"?: string,"p_previous_render"?: string,"p_project": string,"p_queue"?: boolean,"p_site_photo"?: string,"p_style"?: string,"p_tier": string,"p_visible_object_ids"?: (string)[] }; Returns: Json
                           },
"resend_field_measure_request":
{ Args: { "p_project": string }; Returns: Json
                           },
"resend_invite":
{ Args: { "p_ip"?: unknown,"p_membership_id": string,"p_secret": string,"p_token_sha256": string }; Returns: Json
                           },
"resolve_field_conflict":
{ Args: { "p_pin": string,"p_project": string }; Returns: Json
                           },
"resolve_render_link":
{ Args: { "p_token_hash": string }; Returns: Json
                           },
"resolve_sent_package":
{ Args: { "p_token_hash": string }; Returns: {
              "expires_at": string,"kind": string,"model_version_id": string,"project_id": string,"sent_package_id": string,"tenant_id": string
            }[]
                           },
"resolve_share_link":
{ Args: { "p_token_hash": string,"p_view"?: boolean }; Returns: Json
                           },
"respond_edit_request":
{ Args: { "p_ip"?: unknown,"p_project": string,"p_request": string,"p_response": string }; Returns: Json
                           },
"restore_project":
{ Args: { "p_project": string }; Returns: Json
                           },
"retry_import":
{ Args: { "p_job": string,"p_project": string }; Returns: Json
                           },
"retry_render":
{ Args: { "p_render": string }; Returns: Json
                           },
"revert_to_version":
{ Args: { "p_label": string,"p_lock_epoch": number,"p_objects": Json,"p_project": string,"p_version": string }; Returns: Json
                           },
"revision_draft_objects":
{ Args: { "p_project": string }; Returns: (string)[]
                           },
"revision_removed_objects":
{ Args: { "p_project": string }; Returns: Json
                           },
"revoke_share_link":
{ Args: { "p_sent_package": string }; Returns: Json
                           },
"rewrap_my_ai_key":
{ Args: { "p_ciphertext": string,"p_old_version": number,"p_secret_version": number }; Returns: boolean
                           },
"run_render_check":
{ Args: { "p_project": string,"p_tenant": string }; Returns: Json
                           },
"run_version_cleanup":
{ Args: { "p_dry_run"?: boolean,"p_now": string,"p_tenant": string }; Returns: Json
                           },
"save_appliance_rating_defaults":
{ Args: { "p_rows": Json }; Returns: {
              "changed": (string)[],"tenant_id": string
            }[]
                           },
"save_catalog_settings":
{ Args: { "p_settings": Json }; Returns: {
              "changed": (string)[],"tenant_id": string
            }[]
                           },
"save_cleanup_choices":
{ Args: { "p_delete": (string)[],"p_ip"?: unknown,"p_keep": Json,"p_lock_epoch": number,"p_project": string }; Returns: Json
                           },
"save_edge_offer":
{ Args: { "p_choices": (string)[],"p_piece": string,"p_project": string,"p_rates"?: (number)[] }; Returns: Json
                           },
"save_field_measure_session":
{ Args: { "p_project": string,"p_rooms": Json }; Returns: Json
                           },
"save_finish_offer":
{ Args: { "p_items": (string)[],"p_label": string,"p_offer": string,"p_project": string }; Returns: Json
                           },
"save_import_review":
{ Args: { "p_changes": Json,"p_job": string,"p_mode": string,"p_project": string }; Returns: Json
                           },
"save_member":
{ Args: { "p_granted": (string)[],"p_ip"?: unknown,"p_language": string,"p_membership_id": string,"p_role_id": string }; Returns: Json
                           },
"save_member_scope":
{ Args: { "p_ip"?: unknown,"p_membership_id": string,"p_project_ids": (string)[],"p_scope": string }; Returns: Json
                           },
"save_my_ai_key":
{ Args: { "p_app_user_id": string,"p_ciphertext": string,"p_last4": string,"p_secret_version": number,"p_tenant_id": string }; Returns: undefined
                           },
"save_my_notification_settings":
{ Args: { "p_settings": Json }; Returns: undefined
                           },
"save_objects":
{ Args: { "p_changes": Json,"p_lock_epoch": number,"p_project": string }; Returns: Json
                           },
"save_objects_resolving":
{ Args: { "p_changes": Json,"p_lock_epoch": number,"p_project": string,"p_resolves": (string)[] }; Returns: Json
                           },
"save_reference_version":
{ Args: { "p_convert_status": Json,"p_error": string,"p_job": string,"p_layer_state": Json,"p_manifest_path": string,"p_not_read": Json,"p_reference": string,"p_rev_label": string,"p_source_file": string,"p_source_name": string,"p_status": string,"p_units": string }; Returns: string
                           },
"save_render_settings":
{ Args: { "p_allowance"?: Json,"p_tiers": Json }; Returns: {
              "changed": (string)[],"tenant_id": string
            }[]
                           },
"save_takeoff_snapshot":
{ Args: { "p_lines": Json,"p_project": string,"p_schema_version": number,"p_tenant": string,"p_version": string }; Returns: boolean
                           },
"save_translation_draft":
{ Args: { "p_id": string,"p_tenant": string,"p_text_es": string }; Returns: Json
                           },
"send_test_notification":
{ Args: { "p_kind": string,"p_membership_id": string,"p_payload": Json,"p_project_id": string }; Returns: string
                           },
"send_to_client":
{ Args: { "p_expiry_days": number,"p_ip"?: unknown,"p_note": string,"p_project": string,"p_shared"?: Json,"p_sheet_set_id"?: string,"p_sheet_set_kind"?: string,"p_token_hash": string }; Returns: Json
                           },
"set_catalog_spec_sheet":
{ Args: { "p_item": string,"p_path": string }; Returns: string
                           },
"set_checkpoint_thumbnail":
{ Args: { "p_project": string,"p_version": string }; Returns: string
                           },
"set_default_submittal_profile":
{ Args: { "p_id": string }; Returns: string
                           },
"set_design_option_cost_lines":
{ Args: { "p_lines": Json,"p_lock_epoch": number,"p_option": string,"p_project": string }; Returns: Json
                           },
"set_original_layout":
{ Args: { "p_project": string }; Returns: Json
                           },
"set_phase_default":
{ Args: { "p_phase": string,"p_project": string }; Returns: string
                           },
"set_plan_scale":
{ Args: { "p_project": string,"p_scale": number }; Returns: number
                           },
"set_project_status":
{ Args: { "p_project": string,"p_status": string }; Returns: Json
                           },
"set_project_submittal_profile":
{ Args: { "p_profile": string,"p_project": string }; Returns: boolean
                           },
"set_property_record":
{ Args: { "p_legal_description": string,"p_living_area": number,"p_owner": string,"p_parcel_no": string,"p_project": string,"p_source_url": string,"p_year_built": number }; Returns: string
                           },
"set_reference_alignment":
{ Args: { "p_alignment": Json,"p_floor": string,"p_project": string,"p_reference": string }; Returns: undefined
                           },
"set_render_approval":
{ Args: { "p_action": string,"p_ip"?: unknown,"p_render": string }; Returns: Json
                           },
"set_render_bundle":
{ Args: { "p_quality": string,"p_render": string }; Returns: Json
                           },
"set_render_comment_resolved":
{ Args: { "p_comment": string,"p_resolved": boolean }; Returns: Json
                           },
"set_render_local_first":
{ Args: { "p_on": boolean }; Returns: boolean
                           },
"set_render_mask":
{ Args: { "p_render": string }; Returns: Json
                           },
"set_render_model_change":
{ Args: { "p_choice": string,"p_render": string }; Returns: Json
                           },
"settle_supplier_tag_update":
{ Args: { "p_lock_epoch": number,"p_project": string,"p_tag": string }; Returns: Json
                           },
"sign_in_throttle_settle":
{ Args: { "p_attempt_id": string,"p_ip_attempt_id": string }; Returns: undefined
                           },
"sign_in_throttle_take":
{ Args: { "p_email_key": string,"p_ip_key": string,"p_kind": string }; Returns: {
              "allowed": boolean,"attempt_id": string,"ip_attempt_id": string,"limited_by": string
            }[]
                           },
"signup_discard":
{ Args: { "p_signup_id": string }; Returns: boolean
                           },
"signup_email_full":
{ Args: { "p_cap": number }; Returns: boolean
                           },
"signup_email_take":
{ Args: { "p_cap": number }; Returns: Json
                           },
"signup_request":
{ Args: { "p_company_name": string,"p_email": string,"p_ip_key_hash": string,"p_person_name": string,"p_token_sha256": string }; Returns: Json
                           },
"signup_status":
{ Args: { "p_token_sha256": string }; Returns: Json
                           },
"skip_supplier_suggestion":
{ Args: { "p_index": number,"p_job": string,"p_lock_epoch": number,"p_project": string }; Returns: Json
                           },
"snapshot_project_prices":
{ Args: { "p_items": (string)[],"p_project": string }; Returns: number
                           },
"start_checkpoint_thumbnail":
{ Args: { "p_project": string,"p_version": string }; Returns: string
                           },
"start_device_render":
{ Args: { "p_camera_view"?: string,"p_design_option"?: string,"p_inputs"?: Json,"p_project": string,"p_style"?: string,"p_visible_object_ids"?: (string)[] }; Returns: Json
                           },
"start_field_photo":
{ Args: { "p_action": string,"p_ext": string,"p_kind": string,"p_project": string }; Returns: Json
                           },
"supplier_note":
{ Args: { "p_token_hash": string }; Returns: {
              "company": string,"note": string,"project_address": string,"sent_at": string
            }[]
                           },
"sweep_edit_locks":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"sweep_render_checks":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"sweep_share_link_reminders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"sync_field_action":
{ Args: { "p_base_version": string,"p_device": string,"p_id": string,"p_kind": string,"p_ops": Json,"p_photo": string,"p_project": string,"p_queued_at": string,"p_replaces"?: string }; Returns: Json
                           },
"sync_supplier_mismatches":
{ Args: { "p_open": (string)[],"p_project": string,"p_source_file": string }; Returns: number
                           },
"system_backup_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "bytes_copied": number,"finished_at": string,"kind": string,"location": string,"status": string
            }[]
                           },
"take_ai_assistant_slot":
{ Args: Record<PropertyKey, never>; Returns: {
              "refused": string,"slot_id": string
            }[]
                           },
"take_ai_key_attempt":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"touch_last_active":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"update_company_selection":
{ Args: { "p_data": Json,"p_id": string,"p_name": string }; Returns: {
              "created_at": string,
"data": NonNullable<Json>,
"id": string,
"kind": string,
"name": string,
"project_id": string | null,
"source_selection_id": string | null,
"tenant_id": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "material_selection"
        isOneToOne: true
        isSetofReturn: false
      } },
"update_edge_profile":
{ Args: { "p_id": string,"p_name": string,"p_radius": number,"p_svg": string,"p_thickness": number }; Returns: {
              "created_at": string,
"id": string,
"key": string,
"name": string,
"position": number,
"radius": number | null,
"section_svg": string,
"tenant_id": string,
"thickness": number | null,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "edge_profile"
        isOneToOne: false
        isSetofReturn: true
      } },
"update_field_task":
{ Args: { "p_links": Json,"p_project": string,"p_task": string,"p_text": string }; Returns: undefined
                           },
"update_my_profile":
{ Args: { "p_ipad_input_mode": string,"p_language": string }; Returns: {
              "language_changed": boolean,"saved_ipad_input_mode": string,"saved_language": string
            }[]
                           },
"update_my_rail_order":
{ Args: { "p_order": (string)[] }; Returns: (string)[]
                           },
"update_project_code_fields":
{ Args: { "p_changes": Json,"p_project": string }; Returns: Json
                           },
"update_project_settings":
{ Args: { "p_changes": Json,"p_lock_epoch"?: number,"p_project": string }; Returns: Json
                           },
"update_render_label":
{ Args: { "p_code"?: string,"p_name"?: string,"p_render": string }; Returns: Json
                           },
"update_role":
{ Args: { "p_granted": (string)[],"p_ip"?: unknown,"p_name": string,"p_role_id": string }; Returns: Json
                           },
"update_submittal_profile":
{ Args: { "p_changes": Json,"p_id": string }; Returns: Json
                           },
"update_tenant_code_edition":
{ Args: { "p_code_edition": string,"p_optional_load_calc": boolean }; Returns: {
              "changed": (string)[],"code_edition": string,"tenant_defaults": Json,"tenant_id": string
            }[]
                           },
"update_tenant_defaults":
{ Args: { "p_remove": (string)[],"p_set": Json }; Returns: {
              "changed": (string)[],"tenant_defaults": Json,"tenant_id": string
            }[]
                           },
"update_tenant_identity":
{ Args: { "p_contact": Json,"p_license_no": string,"p_logo_path": string,"p_name": string,"p_set_logo": boolean }; Returns: {
              "changed": (string)[],"tenant_contact": Json,"tenant_id": string,"tenant_license_no": string,"tenant_logo_path": string,"tenant_name": string,"tenant_updated_at": string
            }[]
                           },
"update_tenant_title_block":
{ Args: { "p_show_company": boolean }; Returns: {
              "changed": (string)[],"tenant_id": string,"title_block": Json
            }[]
                           },
"verify_client_email":
{ Args: { "p_email": string,"p_ip_key"?: string,"p_token_hash": string }; Returns: Json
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
  "public": {
          Enums: {
            
          }
        }
} as const
