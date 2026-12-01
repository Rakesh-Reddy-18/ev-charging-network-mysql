from typing import Literal

from pydantic import BaseModel, Field

Connector = Literal["CCS2", "Type-2", "CHAdeMO"]
PortStatus = Literal["Available", "Occupied", "Faulted", "Maintenance"]
EMAIL = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


class UserIn(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    email: str = Field(pattern=EMAIL, max_length=160)
    phone: str | None = Field(default=None, max_length=20)
    wallet_balance: float = Field(default=0, ge=0)


class UserUpdate(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    email: str = Field(pattern=EMAIL, max_length=160)
    phone: str | None = Field(default=None, max_length=20)


class TopUp(BaseModel):
    amount: float = Field(gt=0, le=100000)


class VehicleIn(BaseModel):
    user_id: int
    license_plate: str = Field(min_length=1, max_length=20)
    make_model: str = Field(min_length=1, max_length=80)
    battery_capacity_kwh: float = Field(gt=0, le=400)
    supported_connector: Connector


class TariffIn(BaseModel):
    plan_name: str = Field(min_length=1, max_length=60)
    base_rate_per_kwh: float = Field(gt=0, le=1000)
    peak_multiplier: float = Field(default=1.5, ge=1, le=10)
    idle_fee_per_min: float = Field(default=0.5, ge=0, le=1000)


class StartSession(BaseModel):
    port_id: int
    vehicle_id: int
    tariff_id: int
    start_battery_pct: int = Field(ge=0, lt=100)


class EndSession(BaseModel):
    end_battery_pct: int = Field(gt=0, le=100)
    # Simulator aid: pretend the session has been running this long (drives idle fee / peak overlap).
    simulate_elapsed_minutes: float | None = Field(default=None, ge=1, le=1440)


class PortStatusIn(BaseModel):
    status: PortStatus


class StationPatch(BaseModel):
    max_grid_capacity_kw: float | None = Field(default=None, gt=0, le=100000)
    is_active: bool | None = None
