import 'api_contract.dart';

class StaffContextChoice {
  StaffContextChoice(String id, this.name) : id = DecimalId(id).value;
  final String id;
  final String name;
}

class StaffSelection {
  const StaffSelection(this.tenant, this.location);
  final StaffContextChoice tenant;
  final StaffContextChoice location;
}
